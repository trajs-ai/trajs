import type { Credentials } from "@distilled.cloud/cloudflare/Credentials";
import * as R2 from "@distilled.cloud/cloudflare/r2";
import * as S3 from "@distilled.cloud/s3";
import { Bytes } from "@trajs/bytes";
import { ObjectStorageEnv } from "@trajs/env";
import { ByteSize, Effect, Layer, Stream } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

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
          new Error("R2 did not report the size and the modification time."),
        ),
      )
    : Effect.succeed({ size: ByteSize.bytes(size), modifiedAt });

const entryOf = (
  object: S3.Object,
): Effect.Effect<ObjectStorageEnv.Entry, ObjectStorageEnv.ObjectStorageError> => {
  const key = object.Key;

  return key === undefined
    ? Effect.fail(
        ObjectStorageEnv.ObjectStorageError.failed(
          "",
          new Error("R2 listed an object without a key."),
        ),
      )
    : infoOf(key, object.Size, object.LastModified).pipe(Effect.map((info) => ({ key, ...info })));
};

export const layer = (
  bucket: string,
): Layer.Layer<
  ObjectStorageEnv.ObjectStorageEnv,
  R2.S3CredentialsError,
  Credentials | HttpClient.HttpClient
> =>
  Layer.effect(
    ObjectStorageEnv.ObjectStorageEnv,
    Effect.gen(function* () {
      const headObject = yield* S3.headObject;
      const getObject = yield* S3.getObject;
      const listObjectsV2 = yield* S3.listObjectsV2;
      const putObject = yield* S3.putObject;
      const deleteObject = yield* S3.deleteObject;

      const stat = (
        key: string,
      ): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
        headObject({ Bucket: bucket, Key: key }).pipe(
          Effect.mapError(errorOf(key)),
          Effect.flatMap((output) => infoOf(key, output.ContentLength, output.LastModified)),
        );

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

              const output = yield* getObject({
                Bucket: bucket,
                Key: key,
                Range: `bytes=${position}-${position + window - 1}`,
              }).pipe(Effect.mapError(errorOf(key)));

              const body = output.Body;

              if (body === undefined) {
                return yield* ObjectStorageEnv.ObjectStorageError.failed(
                  key,
                  new Error("R2 returned no body."),
                );
              }

              let written = 0;

              yield* body.pipe(
                Stream.mapError((cause) => ObjectStorageEnv.ObjectStorageError.failed(key, cause)),
                Stream.runForEach((chunk) =>
                  Effect.sync(() => {
                    const length = Math.min(chunk.length, window - written);

                    buffer.set(chunk.subarray(0, length), written);
                    written += length;
                  }),
                ),
              );

              return written;
            }),
        });
      };

      return {
        stat,
        list: (options) => {
          const prefix = options?.prefix ?? "";

          return listObjectsV2.pages({ Bucket: bucket, Prefix: options?.prefix }).pipe(
            Stream.mapError(errorOf(prefix)),
            Stream.flatMap((page) => Stream.fromIterable(page.Contents ?? [])),
            Stream.mapEffect(entryOf),
          );
        },
        get: (key) => stat(key).pipe(Effect.map((info) => bytesOf(key, info.size))),
        write: (key, data) =>
          putObject({ Bucket: bucket, Key: key, Body: data }).pipe(
            Effect.asVoid,
            Effect.mapError(errorOf(key)),
          ),
        remove: (key) =>
          deleteObject({ Bucket: bucket, Key: key }).pipe(
            Effect.asVoid,
            Effect.mapError(errorOf(key)),
          ),
      } satisfies ObjectStorageEnv.ObjectStorageEnv;
    }),
  ).pipe(Layer.provide(R2.layerS3()));
