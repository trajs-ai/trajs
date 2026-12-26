import { randomUUID } from "node:crypto";

import * as Bytes from "@trajs/bytes/Bytes";
import { ObjectStorageEnv } from "@trajs/env";
import { ByteSize, Clock, Effect, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import type * as Blocks from "#/internal/storage/blocks.ts";
import type * as Objects from "#/internal/storage/objects.ts";

const { ObjectStorageError } = ObjectStorageEnv;

const info = ({ size, modified }: { readonly size: number; readonly modified: number }) => ({
  size: ByteSize.bytes(size),
  modifiedAt: new Date(modified),
});

const errorOf = (key: string) => (error: SqlError) => ObjectStorageError.failed(key, error);

export const make = (
  objects: ReturnType<typeof Objects.make>,
  blocks: ReturnType<typeof Blocks.make>,
  transaction: SqlClient["withTransaction"],
): ObjectStorageEnv.ObjectStorageEnv => {
  const lookup = Effect.fnUntraced(function* (key: string) {
    if (!key) return yield* ObjectStorageError.invalidKey(key);

    const row = yield* objects.lookup(key).pipe(Effect.mapError(errorOf(key)));

    if (!row) return yield* ObjectStorageError.notFound(key);

    return row;
  });

  const view = (key: string, body: string, size: number) =>
    Bytes.make({
      length: Effect.succeed(ByteSize.bytes(size)),
      read: (buffer, options) => {
        const position =
          options?.position === undefined
            ? 0
            : ByteSize.toNumberUnsafe(ByteSize.fromInputUnsafe(options.position));

        const end = Math.min(size, position + buffer.length);

        if (position >= end) return Effect.succeed(0);

        return blocks.objectRange(body, position, end).pipe(
          Stream.runFold(
            () => 0,
            (written, { start, data }) => {
              const chunk = data.subarray(Math.max(0, position - start), end - start);

              buffer.set(chunk, written);

              return written + chunk.length;
            },
          ),
          Effect.mapError(errorOf(key)),
          Effect.filterOrFail(
            (count) => count === end - position,
            () => ObjectStorageError.notFound(key),
          ),
        );
      },
    });

  return {
    stat: (key) => lookup(key).pipe(Effect.map(info)),
    list: ({ prefix = "" } = {}) =>
      objects.list(prefix).pipe(
        Stream.map((row) => ({ key: row.key, ...info(row) })),
        Stream.mapError(errorOf(prefix)),
      ),
    get: (key) => lookup(key).pipe(Effect.map(({ body, size }) => view(key, body, size))),
    write: (key, data) =>
      Effect.gen(function* () {
        if (!key) return yield* ObjectStorageError.invalidKey(key);

        const body = randomUUID();
        const now = yield* Clock.currentTimeMillis;

        yield* blocks.insertObject(body, data);
        yield* objects.remove(key);
        yield* objects.insert(key, body, data.length, now);
      }).pipe(
        transaction,
        Effect.catchTag("SqlError", (error) => Effect.fail(errorOf(key)(error))),
      ),
    remove: (key) =>
      key
        ? objects.remove(key).pipe(Effect.mapError(errorOf(key)))
        : Effect.fail(ObjectStorageError.invalidKey(key)),
  };
};
