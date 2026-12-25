import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect, Option } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

test("touch creates empty files relative to the working directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/work");
      expectResult(
        yield* ProcessEnv.run({ program: "touch", directory: "/work", args: ["a", "b c"] }),
        "",
      );
      expect(yield* FileSystemEnv.readFile("/work/a")).toHaveLength(0);
      expect(yield* FileSystemEnv.readFile("/work/b c")).toHaveLength(0);
    }),
  ));

test("touch -c leaves a missing path absent", () =>
  inSandbox(
    Effect.gen(function* () {
      expectResult(yield* ProcessEnv.run({ program: "touch", args: ["-c", "missing"] }), "");
      expect(yield* FileSystemEnv.exists("/missing")).toBe(false);
    }),
  ));

test("touch updates an old timestamp without truncating the file", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes("keep"));
      expectResult(
        yield* ProcessEnv.run({ program: "touch", args: ["-t", "200001010000", "data"] }),
        "",
      );

      const old = Option.getOrThrow((yield* fs.stat("/data")).modifiedAt);

      expect(old.getFullYear()).toBe(2000);
      expectResult(yield* ProcessEnv.run({ program: "touch", args: ["data"] }), "");

      const now = Option.getOrThrow((yield* fs.stat("/data")).modifiedAt);

      expect(now.getTime()).toBeGreaterThan(old.getTime());
      expect(yield* FileSystemEnv.readFile("/data")).toEqual(bytes("keep"));
    }),
  ));

test("stat -c reports byte sizes and names in operand order", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/a", bytes("中\n"));
      yield* fs.write("/b c", bytes(""));
      expectResult(
        yield* ProcessEnv.run({ program: "stat", args: ["-c", "%n:%s", "b c", "a"] }),
        "b c:0\na:4\n",
      );
    }),
  ));

test("stat distinguishes a directory from a regular file", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/d");
      yield* fs.write("/d/file", bytes("data"));
      expectResult(
        yield* ProcessEnv.run({ program: "stat", args: ["-c", "%F", "d", "d/file"] }),
        "directory\nregular file\n",
      );
    }),
  ));

test("tee copies bytes to stdout and every destination, truncating old contents", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;
      const data = Uint8Array.of(255, 0, 10, 128);

      yield* fs.write("/input", data);
      yield* fs.write("/left", bytes("old long content"));

      const result = yield* Memenv.runShell("tee left right < input");

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(result.stdout).toEqual(data);
      expect(yield* FileSystemEnv.readFile("/left")).toEqual(data);
      expect(yield* FileSystemEnv.readFile("/right")).toEqual(data);
    }),
  ));

test("tee -a appends only the incoming stream and forwards it downstream", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/out", bytes("old\n"));
      expectResult(yield* Memenv.runShell("printf 'a\\nb\\n' | tee -a out | wc -l"), "2\n");
      expect(yield* FileSystemEnv.readFile("/out")).toEqual(bytes("old\na\nb\n"));
    }),
  ));

test("tee continues writing to other outputs if one destination cannot be opened", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/input", bytes("keep\n"));

      const result = yield* Memenv.runShell("tee missing/out copy < input");

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(text(result.stderr)).toContain("missing/out");
      expect(text(result.stdout)).toBe("keep\n");
      expect(yield* FileSystemEnv.readFile("/copy")).toEqual(bytes("keep\n"));
    }),
  ));
