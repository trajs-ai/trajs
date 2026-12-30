import { Context, Effect, Layer } from "effect";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as Handles from "#/internal/rpc/handles.ts";
import { errorOf } from "#/internal/rpc/process-wire.ts";
import { ProcessEnv, type ProcessHandle } from "#/ProcessEnv.ts";
import { ProcessError } from "#/ProcessError.ts";
import { Command, ExitStatus } from "#/ProcessTypes.ts";
import * as RpcSocket from "#/rpc/RpcSocket.ts";

export const processRpc = RpcGroup.make(
  Rpc.make("spawn", {
    payload: { command: Command, ticket: RpcSocket.Ticket },
    success: Handles.Id,
    error: ProcessError,
  }),
  Rpc.make("exit", { payload: Handles.Id, success: ExitStatus, error: ProcessError }),
  Rpc.make("cancel", { payload: Handles.Id, error: ProcessError }),
  Rpc.make("close", { payload: Handles.Id, error: ProcessError }),
);

export const { handlerLayer, serverLayer } = Handles.make<ProcessHandle, ProcessError>((id) =>
  ProcessError.failed(id, "No such process"),
)(processRpc, ProcessEnv, (host, handles, sockets) => ({
  spawn: ({ command, ticket }, { client }) =>
    handles.open(
      client,
      Effect.fnUntraced(function* (onDisconnect) {
        const failed = errorOf(command.program);
        const socket = yield* sockets.claim(ticket, onDisconnect).pipe(Effect.mapError(failed));
        const process = yield* host.spawn(command);

        yield* socket.process(process).pipe(Effect.mapError(failed));

        return process;
      }),
    ),
  exit: ({ id }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((process) => process.exit)),
  cancel: ({ id }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((process) => process.cancel)),
  close: ({ id }, { client }) => handles.close(client, id),
}));

export type Client = RpcClient.FromGroup<typeof processRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcProcessEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(processRpc),
);

export const layer: Layer.Layer<ProcessEnv, never, Client | RpcSocket.Client> = Layer.effect(
  ProcessEnv,
  Effect.gen(function* () {
    const client = yield* Client;
    const sockets = yield* RpcSocket.Client;

    return {
      spawn: Effect.fnUntraced(function* (command) {
        const failed = errorOf(command.program);

        const { ticket, stdin, stdout, stderr } = yield* sockets.process.pipe(
          Effect.mapError(failed),
        );

        const { id } = yield* Effect.acquireRelease(
          client.spawn({ command, ticket }).pipe(Effect.mapError(failed)),
          ({ id }) => client.close({ id }).pipe(Effect.ignore),
        );

        return {
          stdin,
          stdout,
          stderr,
          exit: client.exit({ id }).pipe(Effect.mapError(failed)),
          cancel: client.cancel({ id }).pipe(Effect.mapError(failed)),
        };
      }),
    };
  }),
);
