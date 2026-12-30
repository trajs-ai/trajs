import { Context, Effect, Layer, Match, Schema } from "effect";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { Socket } from "effect/socket";

import * as Handles from "#/internal/rpc/handles.ts";
import { Command as ProcessCommand, ExitStatus } from "#/ProcessTypes.ts";
import { PtyEnv, PtyError, type PtyHandle } from "#/PtyEnv.ts";
import * as RpcSocket from "#/rpc/RpcSocket.ts";

const Size = Schema.Struct({
  columns: Schema.Finite,
  rows: Schema.Finite,
});

const Command = Schema.Struct({
  ...ProcessCommand.fields,
  size: Schema.optional(Size),
});

export const ptyRpc = RpcGroup.make(
  Rpc.make("open", {
    payload: { command: Command, ticket: RpcSocket.Ticket },
    success: Handles.Id,
    error: PtyError,
  }),
  Rpc.make("resize", { payload: { ...Handles.Id.fields, size: Size }, error: PtyError }),
  Rpc.make("exit", { payload: Handles.Id, success: ExitStatus, error: PtyError }),
  Rpc.make("cancel", { payload: Handles.Id, error: PtyError }),
  Rpc.make("close", { payload: Handles.Id, error: PtyError }),
);

const errorOf =
  (program: string) =>
  (error: PtyError | RpcClientError | Socket.SocketError): PtyError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", "SocketError", (failure) =>
        PtyError.unavailable(program, failure),
      ),
      Match.orElse((error) => error),
    );

export const { handlerLayer, serverLayer } = Handles.make<PtyHandle, PtyError>((id) =>
  PtyError.failed(id, "No such terminal"),
)(ptyRpc, PtyEnv, (host, handles, sockets) => ({
  open: ({ command, ticket }, { client }) =>
    handles.open(
      client,
      Effect.fnUntraced(function* (onDisconnect) {
        const failed = errorOf(command.program);
        const socket = yield* sockets.claim(ticket, onDisconnect).pipe(Effect.mapError(failed));
        const terminal = yield* host.open(command);

        yield* socket.pty(terminal).pipe(Effect.mapError(failed));

        return terminal;
      }),
    ),
  resize: ({ id, size }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.resize(size))),
  exit: ({ id }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.exit)),
  cancel: ({ id }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((terminal) => terminal.cancel)),
  close: ({ id }, { client }) => handles.close(client, id),
}));

export type Client = RpcClient.FromGroup<typeof ptyRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcPtyEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(ptyRpc),
);

export const layer: Layer.Layer<PtyEnv, never, Client | RpcSocket.Client> = Layer.effect(
  PtyEnv,
  Effect.gen(function* () {
    const client = yield* Client;
    const sockets = yield* RpcSocket.Client;

    return {
      open: Effect.fnUntraced(function* (command) {
        const failed = errorOf(command.program);

        const { ticket, input, output } = yield* sockets.pty.pipe(Effect.mapError(failed));

        const { id } = yield* Effect.acquireRelease(
          client.open({ command, ticket }).pipe(Effect.mapError(failed)),
          ({ id }) => client.close({ id }).pipe(Effect.ignore),
        );

        return {
          input,
          output,
          resize: (size) => client.resize({ id, size }).pipe(Effect.mapError(failed)),
          exit: client.exit({ id }).pipe(Effect.mapError(failed)),
          cancel: client.cancel({ id }).pipe(Effect.mapError(failed)),
        };
      }),
    };
  }),
);
