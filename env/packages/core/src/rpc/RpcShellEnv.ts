import { Context, Effect, Layer, Schema } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { errorOf } from "#/internal/rpc/process-wire.ts";
import { ProcessError } from "#/ProcessError.ts";
import { ExitStatus } from "#/ProcessTypes.ts";
import * as ShellEnv from "#/ShellEnv.ts";

const Command = Schema.Struct({ script: Schema.String });

const Result = Schema.Struct({
  stdout: Schema.String,
  stderr: Schema.String,
  exit: ExitStatus,
});

export const shellRpc = RpcGroup.make(
  Rpc.make("run", {
    payload: { command: Command },
    success: Result,
    error: ProcessError,
  }),
);

export const handlerLayer = shellRpc.toLayer(
  Effect.gen(function* () {
    const host = yield* ShellEnv.ShellEnv;

    return { run: ({ command }) => host.run(command) };
  }),
);

export const serverLayer: Layer.Layer<never, never, RpcServer.Protocol | ShellEnv.ShellEnv> =
  RpcServer.layer(shellRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof shellRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcShellEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(shellRpc),
);

export const layer: Layer.Layer<ShellEnv.ShellEnv, never, Client> = Layer.effect(
  ShellEnv.ShellEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      run: (command) => client.run({ command }).pipe(Effect.mapError(errorOf("shell"))),
    };
  }),
);
