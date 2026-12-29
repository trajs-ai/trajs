import { type Cause, Context, Effect, Fiber, Layer, Queue, Schema, Sink, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as Handles from "#/internal/rpc/handles.ts";
import { errorOf } from "#/internal/rpc/process-wire.ts";
import { ProcessEnv } from "#/ProcessEnv.ts";
import { ProcessError } from "#/ProcessError.ts";
import { Command, ExitStatus } from "#/ProcessTypes.ts";

export const processRpc = RpcGroup.make(
  Rpc.make("spawn", { payload: { command: Command }, success: Handles.Id, error: ProcessError }),
  Rpc.make("stdout", {
    payload: Handles.Id,
    success: Schema.Uint8Array,
    error: ProcessError,
    stream: true,
  }),
  Rpc.make("stderr", {
    payload: Handles.Id,
    success: Schema.Uint8Array,
    error: ProcessError,
    stream: true,
  }),
  Rpc.make("write", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: ProcessError,
  }),
  Rpc.make("endStdin", { payload: Handles.Id, error: ProcessError }),
  Rpc.make("exit", { payload: Handles.Id, success: ExitStatus, error: ProcessError }),
  Rpc.make("cancel", { payload: Handles.Id, error: ProcessError }),
  Rpc.make("close", { payload: Handles.Id, error: ProcessError }),
);

const spawn = Effect.fnUntraced(function* (host: ProcessEnv, command: Command) {
  const process = yield* host.spawn(command);
  const input = yield* Queue.bounded<Uint8Array, Cause.Done>(1);

  const writer = yield* Stream.fromQueue(input).pipe(
    Stream.run(process.stdin),
    Effect.ensuring(Queue.shutdown(input)),
    Effect.forkScoped,
  );

  const write = Effect.fnUntraced(function* (data: Uint8Array) {
    if (yield* Queue.offer(input, data)) return;

    yield* Fiber.join(writer);

    return yield* ProcessError.failed(command.program, "Standard input closed");
  });

  const endStdin = Queue.end(input).pipe(Effect.andThen(Fiber.join(writer)));

  return { process, write, endStdin };
});

const make = Effect.gen(function* () {
  const host = yield* ProcessEnv;

  const handles = yield* Handles.make<Effect.Success<ReturnType<typeof spawn>>, ProcessError>(
    (id) => ProcessError.failed(id, "No such process"),
  );

  const handlers = processRpc.toLayer({
    spawn: ({ command }, { client }) => handles.open(client, spawn(host, command)),
    stdout: ({ id }, { client }) =>
      handles.get(client, id).pipe(
        Effect.map(({ process }) => process.stdout),
        Stream.unwrap,
      ),
    stderr: ({ id }, { client }) =>
      handles.get(client, id).pipe(
        Effect.map(({ process }) => process.stderr),
        Stream.unwrap,
      ),
    write: ({ id, data }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap((handle) => handle.write(data))),
    endStdin: ({ id }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap((handle) => handle.endStdin)),
    exit: ({ id }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap(({ process }) => process.exit)),
    cancel: ({ id }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap(({ process }) => process.cancel)),
    close: ({ id }, { client }) => handles.close(client, id),
  });

  const server = RpcServer.layer(processRpc, { onDisconnect: handles.disconnect }).pipe(
    Layer.provide(handlers),
  );

  return { handlers, server };
});

export const handlerLayer = make.pipe(
  Effect.map(({ handlers }) => handlers),
  Layer.unwrap,
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | ProcessEnv> = make.pipe(
  Effect.map(({ server }) => server),
  Layer.unwrap,
);

export type Client = RpcClient.FromGroup<typeof processRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcProcessEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(processRpc),
);

export const layer: Layer.Layer<ProcessEnv, never, Client> = Layer.effect(
  ProcessEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      spawn: Effect.fnUntraced(function* (command) {
        const failed = errorOf(command.program);

        const { id } = yield* Effect.acquireRelease(
          client.spawn({ command }).pipe(Effect.mapError(failed)),
          ({ id }) => client.close({ id }).pipe(Effect.ignore),
        );

        return {
          stdout: client.stdout({ id }).pipe(Stream.mapError(failed)),
          stderr: client.stderr({ id }).pipe(Stream.mapError(failed)),
          stdin: Sink.forEach((data: Uint8Array) => client.write({ id, data })).pipe(
            Sink.mapEffect(() => client.endStdin({ id })),
            Sink.mapError(failed),
          ),
          exit: client.exit({ id }).pipe(Effect.mapError(failed)),
          cancel: client.cancel({ id }).pipe(Effect.mapError(failed)),
        };
      }),
    };
  }),
);
