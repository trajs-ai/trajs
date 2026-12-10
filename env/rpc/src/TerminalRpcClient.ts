import { Context, Layer } from "effect";
import { RpcClient, RpcClientError } from "effect/rpc";

import * as internal from "#/internal/terminal-rpc.ts";

export type Client = RpcClient.FromGroup<
  typeof internal.terminalRpc,
  RpcClientError.RpcClientError
>;

export const Client = Context.Service<Client, Client>()("@trajs/env-rpc/TerminalRpcClient");

// The client writes for the scope of the layer, so every caller shares one
// connection.
export const layer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(internal.terminalRpc),
);
