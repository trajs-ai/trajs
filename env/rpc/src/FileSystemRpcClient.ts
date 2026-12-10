import { Context, Layer } from "effect";
import { RpcClient } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { fileSystemRpc } from "#/internal/file-system-rpc.ts";

export type Client = RpcClient.FromGroup<typeof fileSystemRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env-rpc/FileSystemRpcClient",
);

export const layer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileSystemRpc),
);
