import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import {
  type FileSystemError,
  FileHandleEnv,
  ObjectStorageEnv,
  ObjectStorageWriteEnv,
} from "@trajs/env";
import { Effect, FileSystem, Layer } from "effect";

import { errorOf } from "#/internal/object-storage-error.ts";
import { pathOf } from "#/internal/object-storage-key.ts";

const failed =
  (key: string) =>
  (error: FileSystemError): ObjectStorageEnv.ObjectStorageError =>
    ObjectStorageEnv.ObjectStorageError.failed(key, error);

export const layerObjectStorageWrite = (
  root: string,
): Layer.Layer<
  ObjectStorageWriteEnv.ObjectStorageWriteEnv,
  never,
  FileHandleEnv.FileHandleEnv | FileSystem.FileSystem
> =>
  Layer.effect(
    ObjectStorageWriteEnv.ObjectStorageWriteEnv,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const handle = yield* FileHandleEnv.FileHandleEnv;
      const pathOfKey = pathOf(root);

      return {
        open: (key) =>
          Effect.gen(function* () {
            const path = yield* pathOfKey(key);

            yield* fs.makeDirectory(root, { recursive: true }).pipe(Effect.mapError(errorOf(key)));

            const file = yield* handle
              .open(path, { access: "write" })
              .pipe(Effect.mapError(failed(key)));

            return {
              write: (data) => file.write(data).pipe(Effect.mapError(failed(key))),
              close: Effect.void,
            } satisfies ObjectStorageWriteEnv.ObjectWriter;
          }),
      };
    }),
  );

export const layer = (root: string): Layer.Layer<ObjectStorageWriteEnv.ObjectStorageWriteEnv> =>
  layerObjectStorageWrite(root).pipe(
    Layer.provide(FileHandleEnv.layer),
    Layer.provide(NodeFileSystem.layer),
  );
