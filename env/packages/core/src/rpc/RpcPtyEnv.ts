import { Context, Effect, Layer, Match, Schema, Sink, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as Handles from "#/internal/rpc/process-handles.ts";
import { Id } from "#/internal/rpc/process-wire.ts";
import { Command as ProcessCommand, ExitStatus } from "#/ProcessTypes.ts";
import { PtyEnv, PtyError, type PtyHandle } from "#/PtyEnv.ts";

const Size = Schema.Struct({
  columns: Schema.Finite,
  rows: Schema.Finite,
});

const Command = Schema.Struct({
  ...ProcessCommand.fields,
  size: Schema.optional(Size),
});

export const ptyRpc = RpcGroup.make(
  Rpc.make("open", { payload: { command: Command }, success: Id, error: PtyError }),
  Rpc.make("output", { payload: Id, success: Schema.Uint8Array, error: PtyError, stream: true }),
  Rpc.make("input", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: PtyError,
  }),
  Rpc.make("resize", { payload: { id: Schema.String, size: Size }, error: PtyError }),
  Rpc.make("exit", { payload: Id, success: ExitStatus, error: PtyError }),
  Rpc.make("cancel", { payload: Id, error: PtyError }),
  Rpc.make("close", { payload: Id, error: PtyError }),
);

const make = Effect.gen(function* () {
  const host = yield* PtyEnv;

  const handles = yield* Handles.make<PtyHandle, PtyError>((id) =>
    PtyError.failed(id, "No such terminal"),
  );

  const handlers = ptyRpc.toLayer({
    open: ({ command }, { client }) => handles.open(client, host.open(command)),
    output: ({ id }, { client }) =>
      handles.get(client, id).pipe(
        Effect.map((terminal) => terminal.output),
        Stream.unwrap,
      ),
    input: ({ id, data }, { client }) =>
      handles
        .get(client, id)
        .pipe(Effect.flatMap((terminal) => Stream.run(Stream.make(data), terminal.input))),
    resize: ({ id, size }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.resize(size))),
    exit: ({ id }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.exit)),
    cancel: ({ id }, { client }) =>
      handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.cancel)),
    close: ({ id }, { client }) => handles.close(client, id),
  });

  const server = RpcServer.layer(ptyRpc, { onDisconnect: handles.disconnect }).pipe(
    Layer.provide(handlers),
  );

  return { handlers, server };
});

export const handlerLayer = make.pipe(
  Effect.map(({ handlers }) => handlers),
  Layer.unwrap,
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | PtyEnv> = make.pipe(
  Effect.map(({ server }) => server),
  Layer.unwrap,
);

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
  (error: PtyError | RpcClientError): PtyError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => PtyError.unavailable(program, failure)),
      Match.orElse((error) => error),
    );

export const layer: Layer.Layer<PtyEnv, never, Client> = Layer.effect(
  PtyEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      open: Effect.fnUntraced(function* (command) {
        const failed = errorOf(command.program);

        const { id } = yield* Effect.acquireRelease(
          client.open({ command }).pipe(Effect.mapError(failed)),
          ({ id }) => client.close({ id }).pipe(Effect.ignore),
        );

        return {
          output: client.output({ id }).pipe(Stream.mapError(failed)),
          input: Sink.forEach((data: Uint8Array) =>
            client.input({ id, data }).pipe(Effect.mapError(failed)),
          ),
          resize: (size) => client.resize({ id, size }).pipe(Effect.mapError(failed)),
          exit: client.exit({ id }).pipe(Effect.mapError(failed)),
          cancel: client.cancel({ id }).pipe(Effect.mapError(failed)),
        };
      }),
    };
  }),
);
