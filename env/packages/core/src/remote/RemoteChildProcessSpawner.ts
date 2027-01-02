import {
  Cause,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Layer,
  Schema,
  type Scope,
  type Sink,
  Stream,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { platformError, processRpc } from "#/internal/childProcessError.ts";
import * as Commands from "#/internal/command.ts";
import * as Sessions from "#/internal/sessions.ts";
import * as Stdio from "#/internal/stdio.ts";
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

const Spawn = Schema.Struct({ ticket: RemoteSocket.Ticket, ...Commands.Request.fields });

const Id = RemoteSocket.Id;

const Handle = Schema.Struct({ ...Id.fields, pid: ProcessId });

const error = RemoteChildProcessSpawnerError;

export const childProcessSpawnerRpc = RpcGroup.make(
  Rpc.make("spawn", { payload: Spawn, success: Handle, error }),
  Rpc.make("close", { payload: Id, error }),
  Rpc.make("process.exitStatus", { payload: Id, success: ExitStatus, error }),
  Rpc.make("process.isRunning", { payload: Id, success: Schema.Boolean, error }),
  Rpc.make("process.kill", { payload: { ...Id.fields, ...Commands.KillOptions.fields }, error }),
  Rpc.make("process.unref", { payload: Id, error }),
  Rpc.make("process.reref", { payload: Id, error }),
);

export type Client = RpcClient.FromGroup<typeof childProcessSpawnerRpc, RpcClientError>;

export const Client = Context.Service<Client, Client>(
  "@trajs/env/remote/RemoteChildProcessSpawner/Client",
);

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof childProcessSpawnerRpc>>;

interface Process {
  readonly handle: ChildProcessSpawner.ChildProcessHandle;
  readonly drainFailure: Deferred.Deferred<never, PlatformError>;
  readonly forceKillAfter: Duration.Duration;
  reref?: ChildProcessSpawner.Reref;
}

export const handlerLayer: Layer.Layer<
  Handlers | RemoteSocket.Stdio,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Layer.effectContext(
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const grace = yield* forceKillAfter;

    const sessions = Sessions.make<Process, RemoteChildProcessSpawnerError>(
      error.badArgument("ChildProcess", "spawn", "Invalid or expired ticket"),
      error.invalidHandle,
      (cause) =>
        error.systemError("Unknown", "ChildProcess", "close", { cause: Cause.squash(cause) }),
    );

    const handlers = yield* childProcessSpawnerRpc.toHandlers({
      spawn: Effect.fnUntraced(function* (request) {
        const options = Commands.last(request).options;

        const open = () =>
          spawner.spawn(Commands.toCommand(request, grace)).pipe(
            Effect.map((handle) => ({
              handle,
              drainFailure: Deferred.makeUnsafe<never, PlatformError>(),
              forceKillAfter: options.forceKillAfter ?? grace,
            })),
            Effect.mapError(platformError),
          );

        const { id, handle: process } = yield* sessions.claim(
          request.ticket,
          open,
          ({ handle, drainFailure }) => Stdio.connect(handle, request, drainFailure),
        );

        return { id, pid: process.handle.pid };
      }),
      close: sessions.close,
      "process.exitStatus": (id) =>
        sessions.observe("process.exitStatus", id, ({ handle, drainFailure }) =>
          Deferred.await(drainFailure).pipe(
            Effect.raceFirst(handle.exitStatus),
            Effect.mapError(platformError),
          ),
        ),
      "process.isRunning": Effect.fnUntraced(function* (id) {
        const { handle } = yield* sessions.get("process.isRunning", id);

        return yield* handle.isRunning.pipe(Effect.mapError(platformError));
      }),
      "process.kill": Effect.fnUntraced(function* ({ id, killSignal, forceKillAfter }) {
        const process = yield* sessions.get("process.kill", { id }, { allowClosing: true });

        yield* process.handle
          .kill({
            killSignal,
            forceKillAfter: forceKillAfter ?? process.forceKillAfter,
          })
          .pipe(Effect.mapError(platformError));
      }),
      "process.unref": Effect.fnUntraced(function* (id) {
        const process = yield* sessions.get("process.unref", id);

        process.reref = yield* process.handle.unref.pipe(Effect.mapError(platformError));
      }),
      "process.reref": Effect.fnUntraced(function* (id) {
        const process = yield* sessions.get("process.reref", id);

        if (process.reref) yield* process.reref.pipe(Effect.mapError(platformError));
      }),
    });

    return handlers.pipe(Context.add(RemoteSocket.Stdio, sessions));
  }),
);

export const serverLayer: Layer.Layer<
  RemoteSocket.Stdio,
  never,
  ChildProcessSpawner.ChildProcessSpawner | RpcServer.Protocol
> = RpcServer.layer(childProcessSpawnerRpc).pipe(Layer.provideMerge(handlerLayer));

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(childProcessSpawnerRpc),
);

const isExited = Schema.is(ProcessExitStatus.cases.Exited);

const make = Effect.gen(function* () {
  const client = yield* Client;
  const sockets = yield* RemoteSocket.Client;

  const closeSession = (id: typeof Id.Type) => client.close(id).pipe(processRpc("close"));

  const spawn = Effect.fnUntraced(function* (command: Command, mode?: Commands.OutputMode) {
    const normalized = yield* Commands.normalize(command, mode);

    const acquire = Effect.gen(function* () {
      const connection = yield* sockets.stdio.pipe(
        Effect.mapError((cause) => error.unavailable("spawn", "NotSent", cause)),
      );

      const { id, pid } = yield* client
        .spawn({ ticket: connection.ticket, ...normalized.request })
        .pipe(processRpc("spawn"));

      const stdio = yield* Stdio.client(connection, normalized);

      return { id, pid, ...stdio };
    });

    const { id, pid, io, ioFailure, drained, close } = yield* Sessions.acquire(
      acquire,
      closeSession,
    );

    const status = client["process.exitStatus"]({ id }).pipe(processRpc("process.exitStatus"));

    const exitStatus = yield* ioFailure.pipe(
      Effect.raceFirst(status),
      Effect.cachedWithTTL((exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)),
    );

    const handle: ChildProcessHandle = {
      ...io,
      pid,
      close,
      exitStatus,
      exitCode: exitStatus.pipe(
        Effect.flatMap((status) =>
          isExited(status)
            ? Effect.succeed(status.code)
            : Effect.fail(error.signaled(status.signal)),
        ),
      ),
      isRunning: client["process.isRunning"]({ id }).pipe(processRpc("process.isRunning")),
      kill: (options = {}) =>
        Commands.killOptions(options).pipe(
          Effect.flatMap((options) => client["process.kill"]({ id, ...options })),
          processRpc("process.kill"),
        ),
      unref: client["process.unref"]({ id }).pipe(
        processRpc("process.unref"),
        Effect.as(client["process.reref"]({ id }).pipe(processRpc("process.reref"))),
      ),
    };

    return { handle, ioFailure, drained };
  });

  const streamString = (command: Command, options?: OutputOptions) =>
    spawn(command, options?.includeStderr ? "all" : "stdout").pipe(
      Effect.map(({ handle, ioFailure }) => {
        const stdout = Stream.decodeText(handle.stdout);

        const output = options?.includeStderr
          ? stdout.pipe(Stream.merge(Stream.decodeText(handle.stderr)))
          : stdout;

        return output.pipe(Stream.interruptWhen(ioFailure));
      }),
      Stream.unwrap,
    );

  const streamLines = (command: Command, options?: OutputOptions) =>
    streamString(command, options).pipe(Stream.splitLines);

  return RemoteChildProcessSpawner.of({
    spawn: (command) => spawn(command).pipe(Effect.map(({ handle }) => handle)),
    exitCode: (command) =>
      spawn(command, "exitCode").pipe(
        Effect.flatMap(({ handle, drained }) => handle.exitCode.pipe(Effect.tap(() => drained))),
        Effect.scoped,
      ),
    streamString,
    streamLines,
    lines: (command, options) => streamLines(command, options).pipe(Stream.runCollect),
    string: (command, options) => streamString(command, options).pipe(Stream.mkString),
  });
});

export const layer: Layer.Layer<RemoteChildProcessSpawner, never, Client | RemoteSocket.Client> =
  Layer.effect(RemoteChildProcessSpawner, make);
