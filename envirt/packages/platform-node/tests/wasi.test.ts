import { fileURLToPath } from "node:url";

import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Command } from "@trajs/envirt";
import { Effect, Option, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

import { bytes, expectResult, inSandbox } from "./sandbox.ts";

test("direct execution preserves literal arguments and resolves paths from the virtual directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const name = "a b;$VALUE*";

      yield* fs.makeDirectory("/work");
      yield* fs.write("/" + name, bytes("root\n"));
      yield* fs.write("/work/" + name, bytes("work\n"));

      const result = yield* ProcessEnv.run({
        program: "head",
        args: ["-q", name, "/" + name],
        directory: "/work",
        environment: { PWD: "/", VALUE: "ignored" },
      });

      expectResult(result, "work\nroot\n");
    }),
  ));

test.each(["/missing", "/file"])("an invalid cwd %s cannot fall back to the root", (directory) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/file", bytes("root\n"));

      const error = yield* ProcessEnv.run({
        program: "tee",
        args: ["copy"],
        directory,
      }).pipe(Effect.flip);

      expect(error.reason).toMatchObject({ _tag: "ProcessFailed", program: "tee" });
      expect(yield* FileSystemEnv.exists("/copy")).toBe(false);
    }),
  ),
);

test("the guest sees the virtual root even for an absolute path to a host file", () =>
  inSandbox(
    Effect.gen(function* () {
      const path = fileURLToPath(import.meta.url);
      const result = yield* ProcessEnv.run({ program: "head", args: [path] });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr.length).toBeGreaterThan(0);
    }),
  ));

test("tee transfers binary data larger than the OS pipe and the virtual queues", () =>
  inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;
      const handle = yield* process.spawn({ program: "tee" });
      const chunk = Uint8Array.from({ length: 65536 }, (_, i) => i % 256);

      const input = Stream.range(1, 64, 1).pipe(Stream.map(() => chunk));

      const result = yield* Effect.all(
        {
          input: input.pipe(Stream.run(handle.stdin)),
          output: handle.stdout.pipe(
            Stream.runFold(
              () => 0,
              (offset, data) => {
                for (const byte of data) {
                  if (byte !== offset % 256) throw new Error("Unexpected byte at " + offset);

                  offset++;
                }

                return offset;
              },
            ),
          ),
          stderr: handle.stderr.pipe(Stream.runCount),
          exit: handle.exit,
        },
        { concurrency: "unbounded" },
      );

      expect(result.output).toBe(64 * chunk.length);
      expect(result.stderr).toBe(0);
      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
    }),
  ));

test("output is readable before stdin closes and kill interrupts a blocked WASI read", () =>
  inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;
      const handle = yield* process.spawn({ program: "tee" });
      const input = Stream.make(bytes("ready\n")).pipe(Stream.concat(Stream.never));

      yield* input.pipe(Stream.run(handle.stdin), Effect.forkScoped);

      const line = yield* handle.stdout.pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.runHead,
      );

      expect(line).toEqual(Option.some("ready"));
      yield* handle.kill();
      expect(yield* handle.exit).toMatchObject({ _tag: "Signaled", signal: "SIGTERM" });
      expectResult(yield* ProcessEnv.run({ program: "tee" }), "");
    }),
  ));

test("an invalid module fails the process instead of returning a guest exit status", () =>
  inSandbox(
    Effect.gen(function* () {
      const error = yield* ProcessEnv.run({ program: "invalid" }).pipe(Effect.flip);

      expect(error.reason).toMatchObject({ _tag: "ProcessFailed", program: "invalid" });
      expect(error.message).toContain("CompileError");
    }),
    NodeBash.layer({ commands: [Command.wasm("invalid", fileURLToPath(import.meta.url))] }),
  ));
