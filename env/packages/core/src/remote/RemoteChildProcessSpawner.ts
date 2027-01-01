import {
  Context,
  Duration,
  Effect,
  Layer,
  Schema,
  SchemaGetter,
  type Scope,
  type Sink,
  type Stream,
} from "effect";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Rpc, type RpcClient, RpcGroup, type RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { ExitStatus as ProcessExitStatus } from "#/ProcessTypes.ts";
import { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";
import * as RemoteSocket from "#/remote/RemoteSocket.ts";

export type Command = ChildProcess.Command;

export type ProcessId = ChildProcessSpawner.ProcessId;

export type ExitCode = ChildProcessSpawner.ExitCode;

export type ExitStatus = ChildProcessSpawner.ExitStatus;

export type KillOptions = ChildProcess.KillOptions;

export type Reref = Effect.Effect<void, RemoteChildProcessSpawnerError>;

interface OutputOptions {
  readonly includeStderr?: boolean | undefined;
}

export interface ChildProcessHandle {
  readonly pid: ProcessId;

  readonly close: Effect.Effect<void, RemoteChildProcessSpawnerError>;

  readonly exitCode: Effect.Effect<ExitCode, RemoteChildProcessSpawnerError>;

  readonly exitStatus: Effect.Effect<ExitStatus, RemoteChildProcessSpawnerError>;

  readonly isRunning: Effect.Effect<boolean, RemoteChildProcessSpawnerError>;

  readonly kill: (options?: KillOptions) => Effect.Effect<void, RemoteChildProcessSpawnerError>;

  readonly stdin: Sink.Sink<void, Uint8Array, never, RemoteChildProcessSpawnerError>;

  readonly endStdin: Effect.Effect<void, RemoteChildProcessSpawnerError>;

  readonly stdout: Stream.Stream<Uint8Array, RemoteChildProcessSpawnerError>;

  readonly stderr: Stream.Stream<Uint8Array, RemoteChildProcessSpawnerError>;

  readonly all: Stream.Stream<Uint8Array, RemoteChildProcessSpawnerError>;

  readonly getInputFd: (
    fd: number,
  ) => Sink.Sink<void, Uint8Array, never, RemoteChildProcessSpawnerError>;

  readonly getOutputFd: (fd: number) => Stream.Stream<Uint8Array, RemoteChildProcessSpawnerError>;

  readonly unref: Effect.Effect<Reref, RemoteChildProcessSpawnerError>;
}

export interface RemoteChildProcessSpawner {
  readonly spawn: (
    command: Command,
  ) => Effect.Effect<ChildProcessHandle, RemoteChildProcessSpawnerError, Scope.Scope>;

  readonly exitCode: (command: Command) => Effect.Effect<ExitCode, RemoteChildProcessSpawnerError>;

  readonly streamString: (
    command: Command,
    options?: OutputOptions,
  ) => Stream.Stream<string, RemoteChildProcessSpawnerError>;

  readonly streamLines: (
    command: Command,
    options?: OutputOptions,
  ) => Stream.Stream<string, RemoteChildProcessSpawnerError>;

  readonly lines: (
    command: Command,
    options?: OutputOptions,
  ) => Effect.Effect<Array<string>, RemoteChildProcessSpawnerError>;

  readonly string: (
    command: Command,
    options?: OutputOptions,
  ) => Effect.Effect<string, RemoteChildProcessSpawnerError>;
}

export const RemoteChildProcessSpawner = Context.Service<
  RemoteChildProcessSpawner,
  RemoteChildProcessSpawner
>("@trajs/env/remote/RemoteChildProcessSpawner");

export const forceKillAfter = Context.Reference<Duration.Duration>(
  "@trajs/env/remote/RemoteChildProcessSpawner/forceKillAfter",
  { defaultValue: () => Duration.seconds(5) },
);

const ProcessId = Schema.Natural.check(Schema.isGreaterThan(0)).pipe(Schema.brand("ProcessId"));

const ExitStatus = Schema.Union([
  ProcessExitStatus.cases.Exited,
  ProcessExitStatus.cases.Signaled,
]) satisfies Schema.Codec<
  ExitStatus,
  | { readonly _tag: "Exited"; readonly code: number }
  | { readonly _tag: "Signaled"; readonly signal: ChildProcess.Signal }
>;

const KillOptions = Schema.Struct({
  killSignal: Schema.optional(ProcessExitStatus.cases.Signaled.fields.signal),
  forceKillAfter: Schema.optional(Schema.Duration),
});

// A bare string must stay distinguishable from a redacted word on the wire.
const Word = Schema.Union([
  Schema.String,
  Schema.Struct({ redacted: Schema.String }).pipe(
    Schema.decodeTo(Schema.RedactedFromValue(Schema.String), {
      decode: SchemaGetter.transform(({ redacted }) => redacted),
      encode: SchemaGetter.transform((redacted) => ({ redacted })),
    }),
  ),
]);

const Stdio = Schema.Literals(["pipe", "ignore", "overlapped"]);

const Encoding = Schema.Literals([
  "ascii",
  "utf8",
  "utf-8",
  "utf16le",
  "utf-16le",
  "ucs2",
  "ucs-2",
  "base64",
  "base64url",
  "latin1",
  "binary",
  "hex",
]) satisfies Schema.Codec<ChildProcess.Encoding>;

const Stdin = Schema.Struct({
  stream: Stdio,
  encoding: Schema.optional(Encoding),
  endOnDone: Schema.optional(Schema.Boolean),
});

const Fd = Schema.TemplateLiteral(["fd", Schema.Finite]).check(
  Schema.makeFilter((name) => {
    const fd = Number(name.slice(2));

    return Number.isInteger(fd) && fd >= 3 && fd <= 65535 && name === `fd${fd}`;
  }),
);

// SchemaBinary needs a single string layout for each pipe endpoint.
const isFrom = Schema.Union([Schema.Literals(["stdout", "stderr", "all"]), Fd]).pipe(Schema.is);

const isTo = Schema.Union([Schema.Literal("stdin"), Fd]).pipe(Schema.is);

const From = Schema.String.pipe(Schema.refine(isFrom));

const To = Schema.String.pipe(Schema.refine(isTo));

const Drain = Schema.Array(Schema.Literals(["stdout", "stderr"]));

const AdditionalFd = Schema.Struct({ type: Schema.Literals(["input", "output", "duplex"]) });

const AdditionalFds = Schema.Record(Schema.String, AdditionalFd).check(Schema.isPropertyNames(Fd));

const CommandOptions = Schema.Struct({
  ...KillOptions.fields,
  cwd: Schema.optional(Schema.String),
  env: Schema.optional(Schema.Record(Schema.String, Schema.UndefinedOr(Word))),
  extendEnv: Schema.optional(Schema.Boolean),
  shell: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  detached: Schema.optional(Schema.Boolean),
  windowsHide: Schema.optional(Schema.Boolean),
  stdin: Schema.optional(Stdin),
  stdout: Schema.optional(Stdio),
  stderr: Schema.optional(Stdio),
  additionalFds: Schema.optional(AdditionalFds),
});

const StandardCommand = Schema.Struct({
  command: Schema.NonEmptyString,
  args: Schema.Array(Word),
  options: CommandOptions,
});

const Spawn = Schema.Struct({
  ticket: RemoteSocket.Ticket,
  command: StandardCommand,
  pipes: Schema.Array(
    Schema.Struct({
      from: Schema.optional(From),
      to: Schema.optional(To),
      command: StandardCommand,
    }),
  ),
  drain: Schema.optional(Drain),
});

const Id = RemoteSocket.Id;

const Handle = Schema.Struct({ ...Id.fields, pid: ProcessId });

const error = RemoteChildProcessSpawnerError;

export const childProcessSpawnerRpc = RpcGroup.make(
  Rpc.make("spawn", { payload: Spawn, success: Handle, error }),
  Rpc.make("close", { payload: Id, error }),
  Rpc.make("process.exitStatus", { payload: Id, success: ExitStatus, error }),
  Rpc.make("process.isRunning", { payload: Id, success: Schema.Boolean, error }),
  Rpc.make("process.kill", { payload: { ...Id.fields, ...KillOptions.fields }, error }),
  Rpc.make("process.unref", { payload: Id, error }),
  Rpc.make("process.reref", { payload: Id, error }),
);

export type Client = RpcClient.FromGroup<typeof childProcessSpawnerRpc, RpcClientError>;

export const Client = Context.Service<Client, Client>(
  "@trajs/env/remote/RemoteChildProcessSpawner/Client",
);

const notImplemented = Effect.die(new Error("RemoteChildProcessSpawner is not implemented"));

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof childProcessSpawnerRpc>>;

export const handlerLayer: Layer.Layer<
  Handlers | RemoteSocket.Stdio,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Layer.effectContext(notImplemented);

export const serverLayer: Layer.Layer<
  RemoteSocket.Stdio,
  never,
  ChildProcessSpawner.ChildProcessSpawner | RpcServer.Protocol
> = Layer.effect(RemoteSocket.Stdio, notImplemented);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  notImplemented,
);

export const layer: Layer.Layer<RemoteChildProcessSpawner, never, Client | RemoteSocket.Client> =
  Layer.effect(RemoteChildProcessSpawner, notImplemented);
