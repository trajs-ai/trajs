import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { Bytes } from "@trajs/bytes";
import { ObjectStorageEnv } from "@trajs/env";
import { ByteSize, Effect, FileSystem, Layer, Option, Stream } from "effect";

import { errorOf } from "#/internal/object-storage-error.ts";
import { compareKeys, keyOf, nameOf, pathOf } from "#/internal/object-storage-key.ts";

const positionOf = (options?: Bytes.ReadOptions): bigint =>
  options?.position === undefined
    ? 0n
    : ByteSize.toBigInt(ByteSize.fromInputUnsafe(options.position));

const infoOf = (
  key: string,
  info: FileSystem.File.Info,
): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
  Option.match(info.mtime, {
    onNone: () =>
      Effect.fail(
        ObjectStorageEnv.ObjectStorageError.failed(
          key,
          new Error("The file system did not report the modification time."),
        ),
      ),
    onSome: (modifiedAt) => Effect.succeed({ size: info.size, modifiedAt }),
  });

export const layerObjectStorage = (
  root: string,
): Layer.Layer<ObjectStorageEnv.ObjectStorage, never, FileSystem.FileSystem> =>
  Layer.effect(
    ObjectStorageEnv.ObjectStorage,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const pathOfKey = pathOf(root);

      const stat = (
        key: string,
      ): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
        Effect.gen(function* () {
          const path = yield* pathOfKey(key);
          const info = yield* fs.stat(path).pipe(Effect.mapError(errorOf(key)));

          return yield* infoOf(key, info);
        });

      const bytesOf = (
        key: string,
        size: ByteSize.ByteSize,
      ): Bytes.Bytes<ObjectStorageEnv.ObjectStorageError> =>
        Bytes.make({
          length: Effect.succeed(size),
          read: (buffer, options) =>
            Effect.gen(function* () {
              if (buffer.length === 0) {
                return 0;
              }

              const path = yield* pathOfKey(key);

              return yield* fs.open(path).pipe(
                Effect.flatMap((file) => file.read(buffer, { position: positionOf(options) })),
                Effect.scoped,
                Effect.mapError(errorOf(key)),
              );
            }),
        });

      const entryOf = (
        key: string,
      ): Effect.Effect<ObjectStorageEnv.Entry, ObjectStorageEnv.ObjectStorageError> =>
        stat(key).pipe(Effect.map((info) => ({ key, ...info })));

      return {
        stat,
        list: (options) => {
          const prefix = options?.prefix ?? "";

          return Effect.gen(function* () {
            const names = yield* fs.readDirectory(root).pipe(
              Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
              Effect.mapError(errorOf(prefix)),
            );

            // Only a name this layer wrote decodes back into itself.
            const keys = names
              .filter((name) => nameOf(keyOf(name)) === name)
              .map(keyOf)
              .filter((key) => key.startsWith(prefix))
              .sort(compareKeys);

            return Stream.fromIterable(keys).pipe(Stream.mapEffect(entryOf));
          }).pipe(Stream.unwrap);
        },
        get: (key) => stat(key).pipe(Effect.map((info) => bytesOf(key, info.size))),
        write: (key, data) =>
          Effect.gen(function* () {
            const path = yield* pathOfKey(key);

            yield* fs.makeDirectory(root, { recursive: true }).pipe(Effect.mapError(errorOf(key)));
            yield* fs.writeFile(path, data).pipe(Effect.mapError(errorOf(key)));
          }),
        remove: (key) =>
          Effect.gen(function* () {
            const path = yield* pathOfKey(key);

            yield* fs.remove(path).pipe(
              Effect.catchReason("PlatformError", "NotFound", () => Effect.void),
              Effect.mapError(errorOf(key)),
            );
          }),
      } satisfies ObjectStorageEnv.ObjectStorage;
    }),
  );

export const layer = (root: string): Layer.Layer<ObjectStorageEnv.ObjectStorage> =>
  layerObjectStorage(root).pipe(Layer.provide(NodeFileSystem.layer));
