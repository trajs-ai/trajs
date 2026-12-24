import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { Effect, Layer, Option, Stream } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { describe, expect, it } from "vite-plus/test";

import * as Bytes from "#/Bytes.ts";
import * as BytesStore from "#/BytesStore.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const table = "bytes_store_test";

const layer = (filename: string, chunkSize: number) =>
  BytesStore.layerSql({ table, chunkSize }).pipe(
    Layer.provideMerge(SqliteClient.layer({ filename, disableWAL: true })),
  );

const withStore = <A, E>(
  filename: string,
  f: (store: BytesStore.ByteStore) => Effect.Effect<A, E, SqlClient.SqlClient>,
  chunkSize = 4,
): Promise<A> =>
  Effect.gen(function* () {
    const store = yield* BytesStore.ByteStore;

    return yield* f(store);
  }).pipe(Effect.provide(layer(filename, chunkSize)), Effect.runPromise);

const textOf = (bytes: Bytes.Bytes<BytesStore.ByteStoreError>) =>
  bytes.stream({ chunkSize: 3 }).pipe(
    Stream.runCollect,
    Effect.map((chunks) =>
      decoder.decode(Uint8Array.from(chunks.flatMap((chunk) => Array.from(chunk)))),
    ),
  );

describe("BytesStore SQL layer", () => {
  it("keeps random reads and append for standard object stores", async () => {
    const entries = new Map<string, Uint8Array>();

    const standard: BytesStore.StandardByteStore = {
      get: (key) =>
        Effect.sync(() => {
          const value = entries.get(key);

          return value === undefined ? Option.none() : Option.some(Bytes.makeFromBuffer(value));
        }),
      set: (key, value) =>
        Effect.sync(() => {
          entries.set(key, value.slice());
        }),
      remove: (key) =>
        Effect.sync(() => {
          entries.delete(key);
        }),
      keys: (prefix) =>
        Effect.sync(() => Array.from(entries.keys()).filter((key) => key.startsWith(prefix))),
    };

    const storeLayer = BytesStore.layerFromStandard(standard, { chunkSize: 4 });

    const result = await Effect.gen(function* () {
      const store = yield* BytesStore.ByteStore;
      yield* store.set("key", encoder.encode("abcdefghij"));

      const bytes = yield* store.get("key");
      const random = yield* Bytes.readExactly(bytes, 5, { position: 3 });

      yield* Stream.make(encoder.encode("kl")).pipe(
        Stream.run(store.write("key", { append: true })),
      );

      return {
        random: Option.isSome(random) ? decoder.decode(random.value) : undefined,
        appended: yield* textOf(yield* store.get("key")),
      };
    }).pipe(Effect.provide(storeLayer), Effect.runPromise);

    expect(result).toEqual({ random: "defgh", appended: "abcdefghijkl" });
  });

  it("persists random-access chunked bytes through SQLite", async () => {
    const root = await mkdtemp(join(tmpdir(), "bytes-store-sql-"));
    const filename = join(root, "store.sqlite");

    try {
      await withStore(filename, (store) =>
        Effect.gen(function* () {
          yield* store.set("nested/path", encoder.encode("abcdefghij"));

          const bytes = yield* store.get("nested/path");
          const random = yield* Bytes.readExactly(bytes, 4, { position: 5 });

          expect(Option.isSome(random) ? decoder.decode(random.value) : undefined).toBe("fghi");

          yield* Stream.make(encoder.encode("klmnop")).pipe(
            Stream.run(store.write("nested/path", { append: true })),
          );
          expect(yield* textOf(yield* store.get("nested/path"))).toBe("abcdefghijklmnop");
        }),
      );

      await withStore(
        filename,
        (store) =>
          Effect.gen(function* () {
            expect(yield* textOf(yield* store.get("nested/path"))).toBe("abcdefghijklmnop");

            yield* Stream.make(encoder.encode("q")).pipe(
              Stream.run(store.write("nested/path", { append: true })),
            );
            expect(yield* textOf(yield* store.get("nested/path"))).toBe("abcdefghijklmnopq");

            yield* store.set("nested/path", encoder.encode("xy"));
            expect(yield* textOf(yield* store.get("nested/path"))).toBe("xy");

            const sql = yield* SqlClient.SqlClient;
            const rows = yield* sql<{ id: string }>`SELECT id FROM ${sql(table)}`;
            expect(rows).toHaveLength(2);

            yield* store.set("nested/other", encoder.encode("other"));
            expect([...(yield* store.keys)].sort()).toEqual(["nested/other", "nested/path"]);
            expect(yield* store.size).toBe(2);
            expect(yield* store.has("nested/other")).toBe(true);

            yield* store.clearPrefix("nested/p");
            expect(yield* store.keys).toEqual(["nested/other"]);
            yield* store.remove("nested/other");
            expect(yield* store.isEmpty).toBe(true);

            yield* store.set("literal%_child", encoder.encode("match"));
            yield* store.set("literalZZ_child", encoder.encode("keep"));
            yield* store.set("Literal%_child", encoder.encode("keep"));
            yield* store.clearPrefix("literal%_");
            expect([...(yield* store.keys)].sort()).toEqual(["Literal%_child", "literalZZ_child"]);
          }),
        3,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rolls back a streamed replacement when the source fails", async () => {
    const root = await mkdtemp(join(tmpdir(), "bytes-store-sql-"));
    const filename = join(root, "store.sqlite");

    try {
      await withStore(filename, (store) =>
        Effect.gen(function* () {
          yield* store.set("key", encoder.encode("old"));

          const failed = yield* Effect.flip(
            Stream.concat(
              Stream.make(encoder.encode("abcd")),
              Stream.fail(BytesStore.ByteStoreError.from("key")(new Error("source failed"))),
            ).pipe(Stream.run(store.write("key"))),
          );

          expect(failed).toBeInstanceOf(BytesStore.ByteStoreError);
          expect(yield* textOf(yield* store.get("key"))).toBe("old");
        }),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
