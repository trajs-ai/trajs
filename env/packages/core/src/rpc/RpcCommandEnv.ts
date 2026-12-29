import { Context, Effect, Layer } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as CommandEnv from "#/CommandEnv.ts";
import { errorOf } from "#/internal/rpc/process-wire.ts";
import { ProcessError } from "#/ProcessError.ts";
import { Command } from "#/ProcessTypes.ts";

export const commandRpc = RpcGroup.make(
  Rpc.make("run", {
    payload: { command: Command },
    success: CommandEnv.Result,
    error: ProcessError,
  }),
);

export const handlerLayer = commandRpc.toLayer(
  Effect.gen(function* () {
    const host = yield* CommandEnv.CommandEnv;

    return { run: ({ command }) => host.run(command) };
  }),
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | CommandEnv.CommandEnv> =
  RpcServer.layer(commandRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof commandRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcCommandEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(commandRpc),
);

export const layer: Layer.Layer<CommandEnv.CommandEnv, never, Client> = Layer.effect(
  CommandEnv.CommandEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      run: (command) => client.run({ command }).pipe(Effect.mapError(errorOf(command.program))),
    };
  }),
);
