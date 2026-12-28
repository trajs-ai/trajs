import { Bytes, Context, Effect, Exit, Layer, Match, Schema, Scope, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as PtyEnv from "#/PtyEnv.ts";
import * as processWire from "#/rpc/internal/process-wire.ts";

const Size = Schema.Struct({
  columns: Schema.Finite,
  rows: Schema.Finite,
});

const Command = Schema.Struct({
  ...processWire.Command.fields,
  size: Schema.optional(Size),
});

export const ptyRpc = RpcGroup.make(
  Rpc.make("open", {
    payload: { command: Command },
    success: processWire.Id,
    error: PtyEnv.PtyError,
  }),
  Rpc.make("output", {
    payload: processWire.Id,
    success: Schema.Uint8Array,
    error: PtyEnv.PtyError,
    stream: true,
  }),
  Rpc.make("input", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: PtyEnv.PtyError,
  }),
  Rpc.make("resize", {
    payload: { id: Schema.String, size: Size },
    error: PtyEnv.PtyError,
  }),
  Rpc.make("exit", {
    payload: processWire.Id,
    success: processWire.ExitStatus,
    error: PtyEnv.PtyError,
  }),
  Rpc.make("kill", {
    payload: {
      id: Schema.String,
      options: Schema.optional(processWire.KillOptions),
    },
    error: PtyEnv.PtyError,
  }),
  Rpc.make("close", {
    payload: processWire.Id,
    error: PtyEnv.PtyError,
  }),
);

interface Opened {
  readonly scope: Scope.Closeable;
  readonly terminal: PtyEnv.PtyHandle;
}

export const handlerLayer = ptyRpc.toLayer(
  Effect.gen(function* () {
    const ptyHost = yield* PtyEnv.PtyEnv;
    const opened = new Map<string, Opened>();
    let next = 0;

    const terminalOf = (id: string): Effect.Effect<PtyEnv.PtyHandle, PtyEnv.PtyError> => {
      const entry = opened.get(id);

      if (entry !== undefined) {
        return Effect.succeed(entry.terminal);
      }

      return Effect.fail(PtyEnv.PtyError.failed(id, `No such terminal: '${id}'`));
    };

    yield* Effect.addFinalizer(() =>
      Effect.forEach(opened.values(), (entry) => Scope.close(entry.scope, Exit.void), {
        discard: true,
      }),
    );

    return {
      open: ({ command }) =>
        Effect.gen(function* () {
          const scope = yield* Scope.make();

          const terminal = yield* ptyHost
            .open(command)
            .pipe(Effect.provideService(Scope.Scope, scope));

          const id = String(next++);

          opened.set(id, { scope, terminal });

          return { id };
        }),
      output: ({ id }) =>
        terminalOf(id).pipe(
          Effect.map((terminal) => terminal.output),
          Stream.unwrap,
        ),
      input: ({ id, data }) =>
        terminalOf(id).pipe(
          Effect.flatMap((terminal) => Stream.run(Stream.make(data), terminal.input)),
        ),
      resize: ({ id, size }) =>
        terminalOf(id).pipe(Effect.flatMap((terminal) => terminal.resize(size))),
      exit: ({ id }) => terminalOf(id).pipe(Effect.flatMap((terminal) => terminal.exit)),
      kill: ({ id, options }) =>
        terminalOf(id).pipe(Effect.flatMap((terminal) => terminal.kill(options))),
      close: ({ id }) =>
        Effect.gen(function* () {
          const entry = opened.get(id);

          if (entry !== undefined) {
            opened.delete(id);
            yield* Scope.close(entry.scope, Exit.void);
          }
        }),
    };
  }),
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | PtyEnv.PtyEnv> =
  RpcServer.layer(ptyRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof ptyRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcPtyEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(ptyRpc),
);

const errorOf =
  (program: string) =>
  (error: PtyEnv.PtyError | RpcClientError): PtyEnv.PtyError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => PtyEnv.PtyError.unavailable(program, failure)),
      Match.orElse((error) => error),
    );

const toCommand = (command: PtyEnv.Command): typeof Command.Type => ({
  program: command.program,
  args: command.args === undefined ? undefined : [...command.args],
  directory: command.directory,
  environment: command.environment,
  size: command.size,
});

const toKillOptions = (
  program: string,
  options: ChildProcess.KillOptions,
): Effect.Effect<typeof processWire.KillOptions.Type, PtyEnv.PtyError> =>
  processWire.toKillOptions(options, (reason) => PtyEnv.PtyError.failed(program, reason));

export const layer: Layer.Layer<PtyEnv.PtyEnv, never, Client> = Layer.effect(
  PtyEnv.PtyEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      open: (command) =>
        Effect.gen(function* () {
          const failed = errorOf(command.program);

          const { id } = yield* client
            .open({ command: toCommand(command) })
            .pipe(Effect.mapError(failed));

          yield* Effect.addFinalizer(() => client.close({ id }).pipe(Effect.ignore));

          return {
            output: client.output({ id }).pipe(Stream.mapError(failed)),
            input: Sink.collect<Uint8Array>().pipe(
              Sink.mapEffect((chunks) =>
                client.input({ id, data: Bytes.concat(chunks) }).pipe(Effect.mapError(failed)),
              ),
            ),
            resize: (size) => client.resize({ id, size }).pipe(Effect.mapError(failed)),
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
