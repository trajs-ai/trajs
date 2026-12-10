import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { Effect, Layer, Stream } from "effect";
import { RpcServer } from "effect/rpc";

import { toRpc } from "#/internal/file-system-rpc-error.ts";
import { fileSystemRpc } from "#/internal/file-system-rpc.ts";

export const layer: Layer.Layer<never, never, FileSystemEnv.FileSystem | RpcServer.Protocol> =
  RpcServer.layer(fileSystemRpc).pipe(
    Layer.provide(
      fileSystemRpc.toLayer({
        stat: ({ path }) =>
          FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.stat(path)).pipe(
            Effect.mapError(toRpc),
          ),
        readDirectory: ({ path }) =>
          FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.readDirectory(path)).pipe(
            Effect.mapError(toRpc),
          ),
        makeDirectory: ({ path, recursive }) =>
          FileSystemEnv.FileSystem.use((fileSystem) =>
            fileSystem.makeDirectory(path, { recursive }),
          ).pipe(Effect.mapError(toRpc)),
        remove: ({ path, recursive }) =>
          FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.remove(path, { recursive })).pipe(
            Effect.mapError(toRpc),
          ),
        rename: ({ from, to }) =>
          FileSystemEnv.FileSystem.use((fileSystem) => fileSystem.rename(from, to)).pipe(
            Effect.mapError(toRpc),
          ),
        read: ({ path }) => FileSystemEnv.read(path).pipe(Stream.mapError(toRpc)),
        write: ({ path, data }) => FileSystemEnv.writeFile(path, data).pipe(Effect.mapError(toRpc)),
      }),
    ),
  );
