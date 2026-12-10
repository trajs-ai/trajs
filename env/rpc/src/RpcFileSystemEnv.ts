import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { Bytes, Effect, Layer, Sink, Stream } from "effect";

import { Client } from "#/FileSystemRpcClient.ts";
import { errorOf } from "#/internal/file-system-rpc-error.ts";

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
