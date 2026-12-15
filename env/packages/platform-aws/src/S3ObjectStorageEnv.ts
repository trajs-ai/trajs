import type { _Object } from "@aws-sdk/client-s3";
import { S3Service } from "@effect-aws/client-s3/S3Service";
import { Bytes } from "@trajs/bytes";
import { ObjectStorageEnv } from "@trajs/env";
import { ByteSize, Effect, Layer, Stream } from "effect";

import { errorOf } from "#/internal/object-storage-error.ts";

const positionOf = (options?: Bytes.ReadOptions): number =>
  options?.position === undefined
    ? 0
    : ByteSize.toNumberUnsafe(ByteSize.fromInputUnsafe(options.position));

const infoOf = (
  key: string,
  size: number | undefined,
  modifiedAt: Date | undefined,
): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
  size === undefined || modifiedAt === undefined
    ? Effect.fail(
        ObjectStorageEnv.ObjectStorageError.failed(
          key,
          new Error("S3 did not report the size and the modification time."),
        ),
      )
    : Effect.succeed({ size: ByteSize.bytes(size), modifiedAt });

const entryOf = (
  object: _Object,
): Effect.Effect<ObjectStorageEnv.Entry, ObjectStorageEnv.ObjectStorageError> => {
  const key = object.Key;

  return key === undefined
    ? Effect.fail(
        ObjectStorageEnv.ObjectStorageError.failed(
          "",
          new Error("S3 listed an object without a key."),
        ),
      )
    : infoOf(key, object.Size, object.LastModified).pipe(Effect.map((info) => ({ key, ...info })));
};

export const layerObjectStorage = (
  bucket: string,
): Layer.Layer<ObjectStorageEnv.ObjectStorage, never, S3Service> =>
  Layer.effect(
    ObjectStorageEnv.ObjectStorage,
    Effect.gen(function* () {
      const s3 = yield* S3Service;

      const stat = (
        key: string,
      ): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
        s3.headObject({ Bucket: bucket, Key: key }).pipe(
          Effect.mapError(errorOf(key)),
          Effect.flatMap((output) => infoOf(key, output.ContentLength, output.LastModified)),
        );

      // S3 errors on a range that starts at the end, so the end reads as the end.
      const bytesOf = (
        key: string,
        size: ByteSize.ByteSize,
      ): Bytes.Bytes<ObjectStorageEnv.ObjectStorageError> => {
        const total = ByteSize.toNumberUnsafe(size);

        return Bytes.make({
          length: Effect.succeed(size),
          read: (buffer, options) =>
            Effect.gen(function* () {
              const position = positionOf(options);
              const remaining = total - position;

              if (buffer.length === 0 || remaining <= 0) {
                return 0;
              }

              const window = Math.min(buffer.length, remaining);

              const output = yield* s3
                .getObject({
                  Bucket: bucket,
                  Key: key,
                  Range: `bytes=${position}-${position + window - 1}`,
                })
                .pipe(Effect.mapError(errorOf(key)));

              const body = output.Body;

              if (body === undefined) {
                return yield* ObjectStorageEnv.ObjectStorageError.failed(
                  key,
                  new Error("S3 returned no body."),
                );
              }

              const data = yield* Effect.tryPromise({
                try: () => body.transformToByteArray(),
                catch: (cause) => ObjectStorageEnv.ObjectStorageError.failed(key, cause),
              });

              const length = Math.min(data.length, window);

              buffer.set(data.subarray(0, length));

              return length;
            }),
        });
      };

      return {
        stat,
        list: (options) => {
          const prefix = options?.prefix ?? "";

          return s3.listObjectsV2Stream({ Bucket: bucket, Prefix: options?.prefix }).pipe(
            Stream.mapError(errorOf(prefix)),
            Stream.flatMap((page) => Stream.fromIterable(page.Contents ?? [])),
            Stream.mapEffect(entryOf),
          );
        },
        get: (key) => stat(key).pipe(Effect.map((info) => bytesOf(key, info.size))),
        write: (key, data) =>
          s3
            .putObject({ Bucket: bucket, Key: key, Body: data })
            .pipe(Effect.asVoid, Effect.mapError(errorOf(key))),
        remove: (key) =>
          s3
            .deleteObject({ Bucket: bucket, Key: key })
            .pipe(Effect.asVoid, Effect.mapError(errorOf(key))),
      } satisfies ObjectStorageEnv.ObjectStorage;
    }),
  );

export const layer = (bucket: string): Layer.Layer<ObjectStorageEnv.ObjectStorage> =>
  layerObjectStorage(bucket).pipe(Layer.provide(S3Service.defaultLayer));
