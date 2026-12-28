import { Bytes, Context, Effect, Exit, Layer, Match, Schema, Scope, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as ProcessEnv from "#/ProcessEnv.ts";
import * as processWire from "#/rpc/internal/process-wire.ts";

export const processRpc = RpcGroup.make(
  Rpc.make("spawn", {
    payload: { command: processWire.Command },
    success: processWire.Id,
    error: ProcessEnv.ProcessError,
  }),
  Rpc.make("stdout", {
    payload: processWire.Id,
    success: Schema.Uint8Array,
    error: ProcessEnv.ProcessError,
    stream: true,
  }),
  Rpc.make("stderr", {
    payload: processWire.Id,
    success: Schema.Uint8Array,
    error: ProcessEnv.ProcessError,
    stream: true,
  }),
  Rpc.make("stdin", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: ProcessEnv.ProcessError,
  }),
  Rpc.make("exit", {
    payload: processWire.Id,
    success: processWire.ExitStatus,
    error: ProcessEnv.ProcessError,
  }),
  Rpc.make("kill", {
    payload: {
      id: Schema.String,
      options: Schema.optional(processWire.KillOptions),
    },
    error: ProcessEnv.ProcessError,
  }),
  Rpc.make("close", {
    payload: processWire.Id,
    error: ProcessEnv.ProcessError,
  }),
);

interface Spawned {
  readonly scope: Scope.Closeable;
  readonly process: ProcessEnv.ProcessHandle;
}

export const handlerLayer = processRpc.toLayer(
  Effect.gen(function* () {
    const processHost = yield* ProcessEnv.ProcessEnv;
    const spawned = new Map<string, Spawned>();
    let next = 0;

    const processOf = (
      id: string,
    ): Effect.Effect<ProcessEnv.ProcessHandle, ProcessEnv.ProcessError> => {
      const entry = spawned.get(id);

      if (entry !== undefined) {
        return Effect.succeed(entry.process);
      }

      return Effect.fail(ProcessEnv.ProcessError.failed(id, `No such process: '${id}'`));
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

          const process = yield* processHost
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

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | ProcessEnv.ProcessEnv> =
  RpcServer.layer(processRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof processRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcProcessEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(processRpc),
);

const errorOf =
  (program: string) =>
  (error: ProcessEnv.ProcessError | RpcClientError): ProcessEnv.ProcessError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) =>
        ProcessEnv.ProcessError.unavailable(program, failure),
      ),
      Match.orElse((error) => error),
    );

const toCommand = (command: ProcessEnv.Command): typeof processWire.Command.Type => ({
  program: command.program,
  args: command.args === undefined ? undefined : [...command.args],
  directory: command.directory,
  environment: command.environment,
});

const toKillOptions = (
  program: string,
  options: ChildProcess.KillOptions,
): Effect.Effect<typeof processWire.KillOptions.Type, ProcessEnv.ProcessError> =>
  processWire.toKillOptions(options, (reason) => ProcessEnv.ProcessError.failed(program, reason));

export const layer: Layer.Layer<ProcessEnv.ProcessEnv, never, Client> = Layer.effect(
  ProcessEnv.ProcessEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      spawn: (command) =>
        Effect.gen(function* () {
          const failed = errorOf(command.program);

          const { id } = yield* client
            .spawn({ command: toCommand(command) })
            .pipe(Effect.mapError(failed));

          yield* Effect.addFinalizer(() => client.close({ id }).pipe(Effect.ignore));

          return {
            stdout: client.stdout({ id }).pipe(Stream.mapError(failed)),
            stderr: client.stderr({ id }).pipe(Stream.mapError(failed)),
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
