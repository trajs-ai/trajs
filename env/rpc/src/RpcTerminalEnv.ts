import * as TerminalEnv from "@trajs/env/TerminalEnv";
import {
  Bytes,
  Context,
  Duration,
  Effect,
  Exit,
  Formatter,
  Layer,
  Match,
  Schema,
  Scope,
  Sink,
  Stream,
} from "effect";
import type { ChildProcess } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

// The signals `ChildProcess` names, so an exit and a kill carry the same set.
const Signal = Schema.Literals([
  "SIGABRT",
  "SIGALRM",
  "SIGBUS",
  "SIGCHLD",
  "SIGCONT",
  "SIGEMT",
  "SIGFPE",
  "SIGHUP",
  "SIGILL",
  "SIGINT",
  "SIGIO",
  "SIGIOT",
  "SIGKILL",
  "SIGPIPE",
  "SIGPOLL",
  "SIGPROF",
  "SIGPWR",
  "SIGQUIT",
  "SIGSEGV",
  "SIGSTKFLT",
  "SIGSTOP",
  "SIGSYS",
  "SIGTERM",
  "SIGTRAP",
  "SIGTSTP",
  "SIGTTIN",
  "SIGTTOU",
  "SIGUNUSED",
  "SIGURG",
  "SIGUSR1",
  "SIGUSR2",
  "SIGVTALRM",
  "SIGWINCH",
  "SIGXCPU",
  "SIGXFSZ",
  "SIGBREAK",
  "SIGLOST",
  "SIGINFO",
]);

const Pty = Schema.Struct({
  columns: Schema.Finite,
  rows: Schema.Finite,
});

const Command = Schema.Struct({
  program: Schema.String,
  args: Schema.optional(Schema.Array(Schema.String)),
  directory: Schema.optional(Schema.String),
  environment: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  pty: Schema.optional(Pty),
});

// The exit carries the brand `ChildProcessSpawner` gives an exit code, so a
// decoded value is the status a process reports.
const ExitCode = Schema.Finite.pipe(Schema.brand("ExitCode"));

const ExitStatus = Schema.Union([
  Schema.TaggedStruct("Exited", { code: ExitCode }),
  Schema.TaggedStruct("Signaled", { signal: Signal }),
]);

const KillOptions = Schema.Struct({
  killSignal: Schema.optional(Signal),
  forceKillAfter: Schema.optional(Schema.Duration),
});

const ProcessId = Schema.Struct({ id: Schema.String });

// A process outlives the request that spawned it, so a spawned process answers
// an id and every later call names that id.
export const terminalRpc = RpcGroup.make(
  Rpc.make("spawn", {
    payload: { command: Command },
    success: ProcessId,
    error: TerminalEnv.TerminalError,
  }),
  Rpc.make("stdout", {
    payload: ProcessId,
    success: Schema.Uint8Array,
    error: TerminalEnv.TerminalError,
    stream: true,
  }),
  Rpc.make("stderr", {
    payload: ProcessId,
    success: Schema.Uint8Array,
    error: TerminalEnv.TerminalError,
    stream: true,
  }),
  Rpc.make("stdin", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: TerminalEnv.TerminalError,
  }),
  Rpc.make("exit", {
    payload: ProcessId,
    success: ExitStatus,
    error: TerminalEnv.TerminalError,
  }),
  Rpc.make("kill", {
    payload: { id: Schema.String, options: Schema.optional(KillOptions) },
    error: TerminalEnv.TerminalError,
  }),
  Rpc.make("close", {
    payload: ProcessId,
    error: TerminalEnv.TerminalError,
  }),
);

interface Spawned {
  readonly scope: Scope.Closeable;
  readonly process: TerminalEnv.Process;
}

// The handlers answer for a process that outlives the request that spawned it,
// so the layer keeps one scope per process and closes it when the client does.
export const handlerLayer = terminalRpc.toLayer(
  Effect.gen(function* () {
    const terminal = yield* TerminalEnv.Terminal;
    const spawned = new Map<string, Spawned>();
    let next = 0;

    const processOf = (
      id: string,
    ): Effect.Effect<TerminalEnv.Process, TerminalEnv.TerminalError> => {
      const entry = spawned.get(id);

      if (entry !== undefined) {
        return Effect.succeed(entry.process);
      }

      return Effect.fail(TerminalEnv.TerminalError.failed(id, `No such process: '${id}'`));
    };

    yield* Effect.addFinalizer(() =>
      Effect.forEach(spawned.values(), (entry) => Scope.close(entry.scope, Exit.void), {
        discard: true,
      }),
    );

    return {
      spawn: ({ command }) =>
        Effect.gen(function* () {
          const scope = yield* Scope.make();

          const process = yield* terminal
            .spawn(command)
            .pipe(Effect.provideService(Scope.Scope, scope));

          const id = String(next++);

          spawned.set(id, { scope, process });

          return { id };
        }),
      stdout: ({ id }) =>
        processOf(id).pipe(
          Effect.map((process) => process.stdout),
          Stream.unwrap,
        ),
      stderr: ({ id }) =>
        processOf(id).pipe(
          Effect.map((process) => process.stderr),
          Stream.unwrap,
        ),
      stdin: ({ id, data }) =>
        processOf(id).pipe(
          Effect.flatMap((process) => Stream.run(Stream.make(data), process.stdin)),
        ),
      exit: ({ id }) => processOf(id).pipe(Effect.flatMap((process) => process.exit)),
      kill: ({ id, options }) =>
        processOf(id).pipe(Effect.flatMap((process) => process.kill(options))),
      close: ({ id }) =>
        Effect.gen(function* () {
          const entry = spawned.get(id);

          if (entry !== undefined) {
            spawned.delete(id);
            yield* Scope.close(entry.scope, Exit.void);
          }
        }),
    };
  }),
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | TerminalEnv.Terminal> =
  RpcServer.layer(terminalRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof terminalRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env-rpc/TerminalRpcClient",
);

// The client writes for the scope of the layer, so every caller shares one
// connection.
export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(terminalRpc),
);

// A request that never reached a handler means the host is unreachable, which
// stays distinct from a terminal reason.
const errorOf =
  (program: string) =>
  (error: TerminalEnv.TerminalError | RpcClientError): TerminalEnv.TerminalError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) =>
        TerminalEnv.TerminalError.unavailable(program, failure),
      ),
      Match.orElse((error) => error),
    );

const toCommand = (command: TerminalEnv.Command): typeof Command.Type => ({
  program: command.program,
  args: command.args === undefined ? undefined : [...command.args],
  directory: command.directory,
  environment: command.environment,
  pty: command.pty,
});

// A remote kill waits on a duration the wire states as a duration, so an input
// the duration module cannot read fails before the request leaves.
const toKillOptions = (
  program: string,
  options: ChildProcess.KillOptions,
): Effect.Effect<typeof KillOptions.Type, TerminalEnv.TerminalError> =>
  Effect.gen(function* () {
    const input = options.forceKillAfter;

    if (input === undefined) {
      return { killSignal: options.killSignal, forceKillAfter: undefined };
    }

    const forceKillAfter = yield* Effect.fromOption(Duration.fromInput(input)).pipe(
      Effect.mapError(() =>
        TerminalEnv.TerminalError.failed(program, `Invalid duration: ${Formatter.format(input)}`),
      ),
    );

    return { killSignal: options.killSignal, forceKillAfter };
  });

export const layer: Layer.Layer<TerminalEnv.Terminal, never, Client> = Layer.effect(
  TerminalEnv.Terminal,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      spawn: (command) =>
        Effect.gen(function* () {
          const failed = errorOf(command.program);

          const { id } = yield* client
            .spawn({ command: toCommand(command) })
            .pipe(Effect.mapError(failed));

          // The server keeps the process until the caller's scope ends.
          yield* Effect.addFinalizer(() => client.close({ id }).pipe(Effect.ignore));

          return {
            stdout: client.stdout({ id }).pipe(Stream.mapError(failed)),
            stderr: client.stderr({ id }).pipe(Stream.mapError(failed)),
            // The sink's input ends when it ends, so one request carries it all
            // and closes it.
            stdin: Sink.collect<Uint8Array>().pipe(
              Sink.mapEffect((chunks) =>
                client.stdin({ id, data: Bytes.concat(chunks) }).pipe(Effect.mapError(failed)),
              ),
            ),
            exit: client.exit({ id }).pipe(Effect.mapError(failed)),
            kill: (options) =>
              Effect.gen(function* () {
                const wire =
                  options === undefined
                    ? undefined
                    : yield* toKillOptions(command.program, options);

                return yield* client.kill({ id, options: wire }).pipe(Effect.mapError(failed));
              }),
          };
        }),
    };
  }),
);
