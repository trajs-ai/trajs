import { FileSystemEnv } from "@trajs/env";
import { Effect, Option, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import { bytes, inSandbox } from "./sandbox.ts";

test("a fresh root is an empty directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      expect(yield* fs.stat("/")).toMatchObject({ type: "directory", size: 0 });
      expect(yield* fs.readDirectory("/")).toEqual([]);
    }),
  ));

test("writing snapshots bytes, reports byte size and replaces the previous content", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const input = bytes("你好\0world");

      yield* fs.write("/note", input);
      input.fill(0);

      const info = yield* fs.stat("/note");

      expect(info.type).toBe("file");
      expect(info.size).toBe(12);
      expect(Option.getOrThrow(info.modifiedAt)).toBeInstanceOf(Date);
      expect(yield* FileSystemEnv.readFile("/note")).toEqual(bytes("你好\0world"));

      yield* fs.write("/note", bytes("x"));
      expect(yield* fs.read("/note").pipe(Stream.mkUint8Array)).toEqual(bytes("x"));

      yield* fs.write("/note", new Uint8Array());
      expect((yield* fs.stat("/note")).size).toBe(0);
      expect(yield* FileSystemEnv.readFile("/note")).toHaveLength(0);
    }),
  ));

test("a large binary file streams in order and can be reopened after an early read", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const input = Uint8Array.from({ length: 1024 * 1024 + 13 }, (_, i) => i % 251);

      yield* fs.write("/data", input);

      const first = Option.getOrThrow(yield* fs.read("/data").pipe(Stream.runHead));

      expect(first.length).toBeGreaterThan(0);
      expect(first.length).toBeLessThan(input.length);
      expect(first).toEqual(input.subarray(0, first.length));

      const size = yield* FileSystemEnv.read("/data").pipe(
        Stream.runFold(
          () => 0,
          (offset, chunk) => {
            expect(Buffer.compare(chunk, input.subarray(offset, offset + chunk.length))).toBe(0);

            return offset + chunk.length;
          },
        ),
      );

      expect(size).toBe(input.length);
    }),
  ));

test("recursive mkdir is idempotent and listings contain only immediate children", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work/a/b", { recursive: true });
      yield* fs.makeDirectory("/work/a/b", { recursive: true });
      yield* fs.write("/work//a/./b/../note 1", bytes("read me"));
      yield* fs.write("/work/a/b/nested", bytes("nested"));

      expect(yield* FileSystemEnv.readFile("/work/a/note 1")).toEqual(bytes("read me"));
      expect(yield* fs.readDirectory("/work/a")).toEqual([
        { name: "b", type: "directory" },
        { name: "note 1", type: "file" },
      ]);
      expect((yield* fs.makeDirectory("/work/a").pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemAlreadyExists",
      );
    }),
  ));

test("rename moves a subtree and recursive removal respects path boundaries", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/logs/sub", { recursive: true });
      yield* fs.write("/logs/sub/a", bytes("moved"));
      yield* fs.write("/logs-old", bytes("keep"));
      yield* fs.rename("/logs", "/archive");
      yield* fs.rename("/archive/sub/a", "/archive/result");

      expect(yield* FileSystemEnv.exists("/logs/sub/a")).toBe(false);
      expect(yield* FileSystemEnv.readFile("/archive/result")).toEqual(bytes("moved"));
      expect((yield* fs.remove("/archive").pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemDirectoryNotEmpty",
      );

      yield* fs.remove("/archive/sub");
      yield* fs.remove("/archive", { recursive: true });

      expect(yield* FileSystemEnv.exists("/archive/result")).toBe(false);
      expect(yield* FileSystemEnv.readFile("/logs-old")).toEqual(bytes("keep"));
    }),
  ));

test("failed renames preserve both source and destination", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work");
      yield* fs.write("/work/a", bytes("A"));
      yield* fs.write("/work/b", bytes("B"));

      expect((yield* fs.rename("/work/a", "/work/b").pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemAlreadyExists",
      );
      expect((yield* fs.rename("/work", "/work/sub").pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemInvalidPath",
      );
      expect(yield* FileSystemEnv.readFile("/work/a")).toEqual(bytes("A"));
      expect(yield* FileSystemEnv.readFile("/work/b")).toEqual(bytes("B"));
    }),
  ));

const missing = {
  stat: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.stat(path).pipe(Effect.asVoid),
  read: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.read(path).pipe(Stream.runDrain),
  list: (fs: FileSystemEnv.FileSystemEnv, path: string) =>
    fs.readDirectory(path).pipe(Effect.asVoid),
  remove: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.remove(path),
  rename: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.rename(path, "/target"),
  write: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.write(path, bytes("x")),
  mkdir: (fs: FileSystemEnv.FileSystemEnv, path: string) => fs.makeDirectory(path),
};

test.each(Object.entries(missing))("%s reports a missing path", (_, operation) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const path = "/missing/path";
      const error = yield* operation(fs, path).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "FileSystemError",
        reason: { _tag: "FileSystemNotFound", path },
      });
    }),
  ),
);

test("files and directories cannot be used interchangeably", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/file", bytes("x"));

      expect((yield* fs.readDirectory("/file").pipe(Effect.flip)).reason).toMatchObject({
        _tag: "FileSystemTypeMismatch",
        expected: "directory",
      });
      expect((yield* fs.read("/").pipe(Stream.runDrain, Effect.flip)).reason).toMatchObject({
        _tag: "FileSystemTypeMismatch",
        expected: "file",
      });
      expect((yield* fs.write("/", bytes("x")).pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemTypeMismatch",
      );
    }),
  ));

test("invalid paths and removal of the root fail without altering the tree", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/keep", bytes("x"));

      expect((yield* fs.write("/a\0b", bytes("x")).pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemInvalidPath",
      );
      expect((yield* fs.remove("/", { recursive: true }).pipe(Effect.flip)).reason._tag).toBe(
        "FileSystemInvalidPath",
      );
      expect(yield* FileSystemEnv.exists("/keep")).toBe(true);
    }),
  ));
