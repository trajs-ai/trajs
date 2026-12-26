import { R2 } from "@alchemy.run/cloudflare";
import { Bytes } from "@trajs/bytes";
import { ObjectStorageEnv } from "@trajs/env";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { ByteSize, Effect, Layer, Option, Stream } from "effect";

import { inR2 } from "#/internal/r2.ts";

const positionOf = (options?: Bytes.ReadOptions): number =>
  options?.position === undefined
    ? 0
    : ByteSize.toNumberUnsafe(ByteSize.fromInputUnsafe(options.position));

const infoOf = (object: R2.R2Object): ObjectStorageEnv.Info => ({
  size: ByteSize.bytes(object.size),
  modifiedAt: object.uploaded,
});

const entryOf = (object: R2.R2Object): ObjectStorageEnv.Entry => ({
  key: object.key,
  ...infoOf(object),
});

const errorOf =
  (key: string) =>
  (error: R2.R2Error): ObjectStorageEnv.ObjectStorageError =>
    ObjectStorageEnv.ObjectStorageError.failed(key, error);

export const layerObjectStorage = (
  bucket: R2.Bucket,
): Layer.Layer<ObjectStorageEnv.ObjectStorageEnv, never, R2.ReadWriteBucket | RuntimeContext> =>
  Layer.effect(
    ObjectStorageEnv.ObjectStorageEnv,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;
      const r2 = yield* R2.ReadWriteBucket(bucket);

      const stat = (
        key: string,
      ): Effect.Effect<ObjectStorageEnv.Info, ObjectStorageEnv.ObjectStorageError> =>
        inR2(runtime, r2.head(key)).pipe(
          Effect.mapError(errorOf(key)),
          Effect.flatMap((object) =>
            object === null
              ? ObjectStorageEnv.ObjectStorageError.notFound(key)
              : Effect.succeed(infoOf(object)),
          ),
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

              const object = yield* inR2(
                runtime,
                r2.get(key, { range: { offset: position, length: window } }),
              ).pipe(Effect.mapError(errorOf(key)));

              if (object === null) {
                return yield* ObjectStorageEnv.ObjectStorageError.notFound(key);
              }

              const data = yield* inR2(runtime, object.bytes()).pipe(Effect.mapError(errorOf(key)));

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

          return Stream.paginate<
            string | undefined,
            ObjectStorageEnv.Entry,
            ObjectStorageEnv.ObjectStorageError
          >(undefined, (cursor) =>
            inR2(runtime, r2.list({ prefix: options?.prefix, cursor })).pipe(
              Effect.mapError(errorOf(prefix)),
              Effect.map(
                (page) =>
                  [
                    page.objects.map(entryOf),
                    page.truncated ? Option.some(page.cursor) : Option.none(),
                  ] as const,
              ),
            ),
          );
        },
        get: (key) => stat(key).pipe(Effect.map((info) => bytesOf(key, info.size))),
        write: (key, data) =>
          inR2(runtime, r2.put(key, data)).pipe(Effect.asVoid, Effect.mapError(errorOf(key))),
        remove: (key) => inR2(runtime, r2.delete(key)).pipe(Effect.mapError(errorOf(key))),
      } satisfies ObjectStorageEnv.ObjectStorageEnv;
    }),
  );
