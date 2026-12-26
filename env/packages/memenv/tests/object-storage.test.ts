import { FileSystemEnv, ObjectStorageEnv } from "@trajs/env";
import { ByteSize, Effect, Option, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import { bytes, inSandbox } from "./sandbox.ts";

test("object metadata and listing reflect the latest complete write", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;
      const key = "logs/工具";

      expect(yield* ObjectStorageEnv.exists(key)).toBe(false);
      yield* storage.write(key, bytes("longer"));
      yield* storage.write(key, bytes("中"));

      const info = yield* storage.stat(key);
      const body = yield* storage.get(key);

      expect(info.size).toEqual(ByteSize.bytes(3));
      expect(info.modifiedAt).toBeInstanceOf(Date);
      expect(yield* body.length).toEqual(info.size);
      expect(yield* body.stream().pipe(Stream.mkUint8Array)).toEqual(bytes("中"));
      expect(yield* storage.list().pipe(Stream.runCollect)).toEqual([{ key, ...info }]);

      yield* storage.remove(key);
      yield* storage.remove(key);

      expect(yield* ObjectStorageEnv.exists(key)).toBe(false);
      expect(yield* storage.list().pipe(Stream.runCollect)).toEqual([]);
    }),
  ));

test("a zero-length object exists and every read returns EOF", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;

      yield* storage.write("empty", new Uint8Array());

      const body = yield* storage.get("empty");

      expect(yield* body.length).toEqual(ByteSize.zero);
      expect(yield* body.read(new Uint8Array(4))).toBe(0);
      expect(yield* body.readAlloc(1)).toEqual(Option.none());
      expect(yield* body.stream().pipe(Stream.mkUint8Array)).toHaveLength(0);
    }),
  ));

test("random reads cross blocks, respect byte offsets and stop at EOF", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;
      const data = Uint8Array.from({ length: 256 * 1024 + 7 }, (_, i) => i % 251);

      yield* storage.write("blob", data);

      const body = yield* storage.get("blob");
      const buffer = new Uint8Array(8).fill(255);
      const position = data.length - 3;

      expect(yield* body.read(buffer, { position })).toBe(3);
      expect(buffer.slice(0, 3)).toEqual(data.slice(position));
      expect(buffer.slice(3)).toEqual(new Uint8Array(5).fill(255));
      expect(yield* body.readAlloc(4, { position: data.length })).toEqual(Option.none());
      expect(yield* body.readAlloc(8, { position: 65533 })).toEqual(
        Option.some(data.slice(65533, 65541)),
      );

      const range = body.stream({ offset: 32765, bytesToRead: 65544, chunkSize: 4096 });

      const actual = yield* range.pipe(
        Stream.tap((chunk) =>
          Effect.sync(() => {
            expect(chunk.length).toBeLessThanOrEqual(4096);
          }),
        ),
        Stream.mkUint8Array,
      );

      expect(Buffer.compare(actual, data.subarray(32765, 98309))).toBe(0);
    }),
  ));

const keys = ["a/𐀀", "a/\uE000", "a/_", "a/../b", "a/%x", "a/b", "a//b", "a/%", "ab", "b"];

test.each([
  { prefix: "a/", expected: ["a/%", "a/%x", "a/../b", "a//b", "a/_", "a/b", "a/\uE000", "a/𐀀"] },
  { prefix: "a/%", expected: ["a/%", "a/%x"] },
  { prefix: "a/_", expected: ["a/_"] },
  { prefix: "a/../", expected: ["a/../b"] },
  { prefix: "a/𐀀", expected: ["a/𐀀"] },
  { prefix: "missing", expected: [] },
])("list matches literal prefix '$prefix' in UTF-8 byte order", ({ prefix, expected }) =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;

      yield* Effect.forEach(keys, (key) => storage.write(key, bytes(key)), { discard: true });

      const found = yield* storage.list({ prefix }).pipe(
        Stream.map(({ key }) => key),
        Stream.runCollect,
      );

      expect(found).toEqual(expected);
    }),
  ),
);

test("files and objects with identical names have separate contents and lifetimes", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* storage.write("/same", bytes("object"));
      expect(yield* FileSystemEnv.exists("/same")).toBe(false);

      yield* fs.write("/same", bytes("file"));

      const body = yield* storage.get("/same");

      expect(yield* body.stream().pipe(Stream.mkUint8Array)).toEqual(bytes("object"));
      yield* storage.remove("/same");
      expect(yield* FileSystemEnv.readFile("/same")).toEqual(bytes("file"));
    }),
  ));

test("an old view cannot mix bytes from a replacement object into an earlier read", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;

      yield* storage.write("key", bytes("first"));

      const old = yield* storage.get("key");

      expect(yield* old.readAlloc(2)).toEqual(Option.some(bytes("fi")));
      yield* storage.write("key", bytes("other"));

      const next = yield* old.readAlloc(3, { position: 2 }).pipe(Effect.result);

      if (next._tag === "Success") {
        expect(next.success).toEqual(Option.some(bytes("rst")));
      } else {
        expect(next.failure._tag).toBe("ObjectStorageError");
      }

      const current = yield* storage.get("key");

      expect(yield* current.readAlloc(5)).toEqual(Option.some(bytes("other")));
    }),
  ));

test("invalid keys and missing objects report distinct typed errors", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;

      expect((yield* storage.write("", bytes("x")).pipe(Effect.flip)).reason).toMatchObject({
        _tag: "ObjectStorageInvalidKey",
        key: "",
      });
      expect((yield* storage.stat("gone").pipe(Effect.flip)).reason).toMatchObject({
        _tag: "ObjectStorageNotFound",
        key: "gone",
      });
      expect((yield* storage.get("gone").pipe(Effect.flip)).reason).toMatchObject({
        _tag: "ObjectStorageNotFound",
        key: "gone",
      });
    }),
  ));

test("concurrent writes publish one complete object without mixing blocks", () =>
  inSandbox(
    Effect.gen(function* () {
      const storage = yield* ObjectStorageEnv.ObjectStorageEnv;
      const first = new Uint8Array(512 * 1024 + 1).fill(1);
      const second = new Uint8Array(256 * 1024 + 3).fill(2);

      yield* Effect.all([storage.write("key", first), storage.write("key", second)], {
        concurrency: "unbounded",
      });

      const body = yield* storage.get("key");
      const actual = yield* body.stream().pipe(Stream.mkUint8Array);

      expect(Buffer.compare(actual, first) === 0 || Buffer.compare(actual, second) === 0).toBe(
        true,
      );
      expect((yield* storage.stat("key")).size).toEqual(yield* body.length);
    }),
  ));
