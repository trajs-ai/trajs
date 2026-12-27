import { FileSystemEnv } from "@trajs/env";
import { Bash, Command } from "@trajs/envirt";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

const layer = NodeBash.layer({ commands: Command.coreutils });

test("js extracts a binary payload without writing the surrounding frame", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/frame", new Uint8Array([1, 0, 255, 128, 2]));
      yield* fs.write(
        "/extract.js",
        bytes(`
          const frame = await fs.readFile("frame");
          await fs.writeFile("payload", frame.subarray(1, -1));
        `),
      );

      expectResult(yield* Bash.runShell("js extract.js"), "");
      expect(yield* FileSystemEnv.readFile("/payload")).toEqual(new Uint8Array([0, 255, 128]));
    }),
    layer,
  ));

test("js recovers from a cache miss and reuses the saved value on the next run", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write(
        "/cache.js",
        bytes(`
          try {
            console.log(await fs.readTextFile("cache/v1/value"));
          } catch {
            const value = await fs.readTextFile("source");
            await fs.mkdir("cache/v1", { recursive: true });
            await fs.writeTextFile("cache/v1/temp", value);
            await fs.rename("cache/v1/temp", "cache/v1/value");
            console.log(value);
          }
        `),
      );

      expectResult(yield* Bash.runShell("printf original > source && js cache.js"), "original\n");
      expectResult(yield* Bash.runShell("rm source && js cache.js"), "original\n");
      expect(yield* FileSystemEnv.exists("/cache/v1/temp")).toBe(false);
    }),
    layer,
  ));

test("an uncaught non-recursive removal fails the command and preserves the directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/clean.js", bytes('await fs.remove("reports");'));

      const result = yield* Bash.runShell(`
        mkdir reports && echo keep > reports/data
        js clean.js && echo removed
      `);

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(text(result.stdout)).toBe("");
      expect(text(result.stderr)).toContain("reports");
      expectResult(yield* Bash.runShell("cat reports/data"), "keep\n");
    }),
    layer,
  ));
