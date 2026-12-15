import { S3Service } from "@effect-aws/client-s3/S3Service";
import { ObjectStorageEnv, ObjectStorageWriteEnv } from "@trajs/env";
import { Bytes as ByteArray, Effect, Layer } from "effect";

import { errorOf } from "#/internal/object-storage-error.ts";

// S3 refuses a part under 5 MiB unless it is the last one.
const partSize = 5 * 1024 * 1024;

interface Part {
  readonly ETag: string;
  readonly PartNumber: number;
}

export const layerObjectStorageWrite = (
  bucket: string,
): Layer.Layer<ObjectStorageWriteEnv.ObjectStorageWrite, never, S3Service> =>
  Layer.effect(
    ObjectStorageWriteEnv.ObjectStorageWrite,
    Effect.gen(function* () {
      const s3 = yield* S3Service;

      return {
        open: (key) =>
          Effect.gen(function* () {
            const parts: Part[] = [];

            let pending: Uint8Array[] = [];
            let pendingBytes = 0;
            let partNumber = 1;
            let uploadId: string | undefined;
            let closed = false;

            const start = (): Effect.Effect<string, ObjectStorageEnv.ObjectStorageError> => {
              if (uploadId !== undefined) {
                return Effect.succeed(uploadId);
              }

              return s3.createMultipartUpload({ Bucket: bucket, Key: key }).pipe(
                Effect.mapError(errorOf(key)),
                Effect.flatMap((created) => {
                  const id = created.UploadId;

                  return id === undefined
                    ? Effect.fail(
                        ObjectStorageEnv.ObjectStorageError.failed(
                          key,
                          new Error("S3 started no upload."),
                        ),
                      )
                    : Effect.sync(() => {
                        uploadId = id;

                        return id;
                      });
                }),
              );
            };

            const flush = (): Effect.Effect<void, ObjectStorageEnv.ObjectStorageError> =>
              Effect.gen(function* () {
                if (pendingBytes === 0) {
                  return;
                }

                const data = ByteArray.concat(pending);
                const number = partNumber;

                pending = [];
                pendingBytes = 0;
                partNumber += 1;

                const id = yield* start();

                const output = yield* s3
                  .uploadPart({
                    Bucket: bucket,
                    Key: key,
                    UploadId: id,
                    PartNumber: number,
                    Body: data,
                  })
                  .pipe(Effect.mapError(errorOf(key)));

                parts.push({ ETag: output.ETag ?? "", PartNumber: number });
              });

            // An abandoned scope aborts the upload instead of publishing it.
            yield* Effect.addFinalizer(() =>
              closed || uploadId === undefined
                ? Effect.void
                : s3
                    .abortMultipartUpload({ Bucket: bucket, Key: key, UploadId: uploadId })
                    .pipe(Effect.ignore),
            );

            return {
              write: (data) =>
                Effect.suspend(() => {
                  pending.push(data);
                  pendingBytes += data.length;

                  return pendingBytes >= partSize ? flush() : Effect.void;
                }),
              close: Effect.suspend(() => {
                if (closed) {
                  return Effect.void;
                }

                closed = true;

                return flush().pipe(
                  Effect.flatMap(() => {
                    // S3 completes only an upload with a part, so an object with no
                    // bytes takes one plain request.
                    if (parts.length === 0 || uploadId === undefined) {
                      return s3
                        .putObject({ Bucket: bucket, Key: key, Body: new Uint8Array(0) })
                        .pipe(Effect.asVoid, Effect.mapError(errorOf(key)));
                    }

                    return s3
                      .completeMultipartUpload({
                        Bucket: bucket,
                        Key: key,
                        UploadId: uploadId,
                        MultipartUpload: { Parts: parts },
                      })
                      .pipe(Effect.asVoid, Effect.mapError(errorOf(key)));
                  }),
                );
              }),
            } satisfies ObjectStorageWriteEnv.ObjectWriter;
          }),
      };
    }),
  );

export const layer = (bucket: string): Layer.Layer<ObjectStorageWriteEnv.ObjectStorageWrite> =>
  layerObjectStorageWrite(bucket).pipe(Layer.provide(S3Service.defaultLayer));
