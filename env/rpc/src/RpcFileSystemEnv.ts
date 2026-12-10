import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { FileSystemError } from "@trajs/env/FileSystemError";
import { Entry, Info } from "@trajs/env/FileSystemTypes";
import { Bytes, Context, Effect, Layer, Match, Schema, Sink, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

const pathPayload = Schema.Struct({ path: Schema.String });

const directoryPayload = Schema.Struct({
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
});

const renamePayload = Schema.Struct({ from: Schema.String, to: Schema.String });

const writePayload = Schema.Struct({
  path: Schema.String,
  data: Schema.Uint8Array,
});

export const fileSystemRpc = RpcGroup.make(
  Rpc.make("stat", { payload: pathPayload, success: Info, error: FileSystemError }),
  Rpc.make("readDirectory", {
    payload: pathPayload,
    success: Schema.Array(Entry),
    error: FileSystemError,
  }),
  Rpc.make("makeDirectory", { payload: directoryPayload, error: FileSystemError }),
  Rpc.make("remove", { payload: directoryPayload, error: FileSystemError }),
  Rpc.make("rename", { payload: renamePayload, error: FileSystemError }),
  Rpc.make("read", {
    payload: pathPayload,
    success: Schema.Uint8Array,
    error: FileSystemError,
    stream: true,
  }),
  Rpc.make("write", { payload: writePayload, error: FileSystemError }),
);

export const handlerLayer = fileSystemRpc.toLayer({
  stat: ({ path }) => FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.stat(path)),
  readDirectory: ({ path }) =>
    FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.readDirectory(path)),
  makeDirectory: ({ path, recursive }) =>
    FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.makeDirectory(path, { recursive })),
  remove: ({ path, recursive }) =>
    FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.remove(path, { recursive })),
  rename: ({ from, to }) =>
    FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.rename(from, to)),
  read: ({ path }) => FileSystemEnv.read(path),
  write: ({ path, data }) => FileSystemEnv.writeFile(path, data),
});

export const serverLayer: Layer.Layer<never, never, FileSystemEnv.FileSystem | RpcServer.Protocol> =
  RpcServer.layer(fileSystemRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof fileSystemRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env-rpc/FileSystemRpcClient",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileSystemRpc),
);

// A failure before the handler answers means the host is unreachable, which stays
// distinct from a file system reason.
const errorOf =
  (path: string) =>
  (error: FileSystemError | RpcClientError): FileSystemError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => FileSystemError.unavailable(path, failure)),
      Match.orElse((error) => error),
    );

export const layer: Layer.Layer<FileSystemEnv.FileSystem, never, Client> = Layer.effect(
  FileSystemEnv.FileSystem,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      stat: (path) => client.stat({ path }).pipe(Effect.mapError(errorOf(path))),
      readDirectory: (path) => client.readDirectory({ path }).pipe(Effect.mapError(errorOf(path))),
      makeDirectory: (path, options) =>
        client
          .makeDirectory({ path, recursive: options?.recursive })
          .pipe(Effect.mapError(errorOf(path))),
      remove: (path, options) =>
        client.remove({ path, recursive: options?.recursive }).pipe(Effect.mapError(errorOf(path))),
      rename: (from, to) => client.rename({ from, to }).pipe(Effect.mapError(errorOf(from))),
      read: (path) => client.read({ path }).pipe(Stream.mapError(errorOf(path))),
      // The protocol has no client-side stream, so the bytes arrive at the server
      // as one write.
      write: (path) =>
        Sink.collect<Uint8Array>().pipe(
          Sink.ignoreLeftover,
          Sink.mapEffect((chunks) =>
            client.write({ path, data: Bytes.concat(chunks) }).pipe(Effect.mapError(errorOf(path))),
          ),
        ),
    };
  }),
);
