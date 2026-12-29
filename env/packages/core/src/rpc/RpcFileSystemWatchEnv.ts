import { Context, Layer, Schema, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { FileSystemError } from "#/FileSystemError.ts";
import { WatchEvent } from "#/FileSystemTypes.ts";
import { FileSystemWatchEnv } from "#/FileSystemWatchEnv.ts";
import { errorOf } from "#/internal/rpc/file-system-wire.ts";

export const fileSystemWatchRpc = RpcGroup.make(
  Rpc.make("watch", {
    payload: { path: Schema.String, recursive: Schema.optional(Schema.Boolean) },
    success: WatchEvent,
    error: FileSystemError,
    stream: true,
  }),
);

export const handlerLayer = fileSystemWatchRpc.toLayer(
  FileSystemWatchEnv.useSync((host) => ({
    watch: ({ path, recursive }) => host.watch(path, { recursive }),
  })),
);

export const serverLayer: Layer.Layer<never, never, FileSystemWatchEnv | RpcServer.Protocol> =
  RpcServer.layer(fileSystemWatchRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof fileSystemWatchRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcFileSystemWatchEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileSystemWatchRpc),
);

export const layer: Layer.Layer<FileSystemWatchEnv, never, Client> = Layer.effect(
  FileSystemWatchEnv,
  Client.useSync((client) => ({
    watch: (path, options) =>
      client.watch({ path, recursive: options?.recursive }).pipe(Stream.mapError(errorOf(path))),
  })),
);
