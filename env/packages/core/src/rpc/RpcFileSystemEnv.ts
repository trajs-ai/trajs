import { Context, Effect, Layer, Schema, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { FileSystemEnv } from "#/FileSystemEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";
import { Entry, Info } from "#/FileSystemTypes.ts";
import { errorOf } from "#/internal/rpc/file-system-wire.ts";

const pathPayload = Schema.Struct({ path: Schema.String });

export const fileSystemRpc = RpcGroup.make(
  Rpc.make("stat", { payload: pathPayload, success: Info, error: FileSystemError }),
  Rpc.make("readDirectory", {
    payload: pathPayload,
    success: Schema.Array(Entry),
    error: FileSystemError,
  }),
  Rpc.make("createFile", {
    payload: { path: Schema.String, mode: Schema.optional(Schema.Int) },
    error: FileSystemError,
  }),
  Rpc.make("makeDirectory", {
    payload: {
      path: Schema.String,
      recursive: Schema.optional(Schema.Boolean),
      mode: Schema.optional(Schema.Int),
    },
    error: FileSystemError,
  }),
  Rpc.make("remove", {
    payload: { path: Schema.String, recursive: Schema.optional(Schema.Boolean) },
    error: FileSystemError,
  }),
  Rpc.make("rename", {
    payload: { from: Schema.String, to: Schema.String },
    error: FileSystemError,
  }),
  Rpc.make("read", {
    payload: pathPayload,
    success: Schema.Uint8Array,
    error: FileSystemError,
    stream: true,
  }),
  Rpc.make("write", {
    payload: { path: Schema.String, data: Schema.Uint8Array },
    error: FileSystemError,
  }),
);

export const handlerLayer = fileSystemRpc.toLayer(
  FileSystemEnv.useSync((host) => ({
    stat: ({ path }) => host.stat(path),
    readDirectory: ({ path }) => host.readDirectory(path),
    createFile: ({ path, mode }) => host.createFile(path, { mode }),
    makeDirectory: ({ path, recursive, mode }) => host.makeDirectory(path, { recursive, mode }),
    remove: ({ path, recursive }) => host.remove(path, { recursive }),
    rename: ({ from, to }) => host.rename(from, to),
    read: ({ path }) => host.read(path),
    write: ({ path, data }) => host.write(path, data),
  })),
);

export const serverLayer: Layer.Layer<never, never, FileSystemEnv | RpcServer.Protocol> =
  RpcServer.layer(fileSystemRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof fileSystemRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcFileSystemEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileSystemRpc),
);

export const layer: Layer.Layer<FileSystemEnv, never, Client> = Layer.effect(
  FileSystemEnv,
  Client.useSync((client) => ({
    stat: (path) => client.stat({ path }).pipe(Effect.mapError(errorOf(path))),
    readDirectory: (path) => client.readDirectory({ path }).pipe(Effect.mapError(errorOf(path))),
    createFile: (path, options) =>
      client.createFile({ path, mode: options?.mode }).pipe(Effect.mapError(errorOf(path))),
    makeDirectory: (path, options) =>
      client
        .makeDirectory({ path, recursive: options?.recursive, mode: options?.mode })
        .pipe(Effect.mapError(errorOf(path))),
    remove: (path, options) =>
      client.remove({ path, recursive: options?.recursive }).pipe(Effect.mapError(errorOf(path))),
    rename: (from, to) => client.rename({ from, to }).pipe(Effect.mapError(errorOf(from))),
    read: (path) => client.read({ path }).pipe(Stream.mapError(errorOf(path))),
    write: (path, data) => client.write({ path, data }).pipe(Effect.mapError(errorOf(path))),
  })),
);
