import { FileSystemEnv } from "@trajs/env";
import { Bash, Command } from "@trajs/envirt";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

const layer = NodeBash.layer({ commands: Command.coreutils });

const tsconfig = JSON.stringify({
  compilerOptions: {
    target: "es2023",
    module: "esnext",
    rewriteRelativeImportExtensions: true,
    outDir: "dist",
    noEmitOnError: true,
  },
});

test("tsc honors the noEmitOnError in the project config", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work");
      yield* fs.write("/work/tsconfig.json", bytes(tsconfig));
      yield* fs.write(
        "/work/main.ts",
        bytes("const greet = (name: string): string => `hi ${name}`;\nconsole.log(greet(42));\n"),
      );

      const result = yield* Bash.runShell("cd /work && tsc");

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(text(result.stdout)).toContain("TS2345");
      expect(text(result.stderr)).toBe("");
      expect(yield* FileSystemEnv.exists("/work/dist")).toBe(false);
    }),
    layer,
  ));

test("tsc emits JavaScript that runs in QuickJS", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work");
      yield* fs.write("/work/tsconfig.json", bytes(tsconfig));
      yield* fs.write(
        "/work/format.ts",
        bytes('export const label = (id: number) => "row-" + id;'),
      );
      yield* fs.write(
        "/work/main.ts",
        bytes('import { label } from "./format.ts"; console.log(label(42));'),
      );

      expectResult(yield* Bash.runShell("cd /work && tsc && js dist/main.js"), "row-42\n");
    }),
    layer,
  ));

test("ts loads helpers beside the script and processes files in the caller's directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/tools");
      yield* fs.write(
        "/tools/format.ts",
        bytes(`
          export async function describe(path: string) {
            const { size } = await fs.stat(path);
            const text = await fs.readTextFile(path);
            return text.toUpperCase() + " (" + size + " bytes)";
          }
        `),
      );
      yield* fs.write(
        "/tools/report.ts",
        bytes(`
          import { describe } from "./format.ts";

          const lines: string[] = [];
          for await (const entry of fs.readDir("inbox")) {
            if (entry.isFile) lines.push(await describe("inbox/" + entry.name));
          }
          await fs.writeTextFile("report.txt", lines.sort().join("\\n"));
        `),
      );

      const result = yield* Bash.runShell(`
        mkdir -p /work/inbox/archive && cd /work
        printf 'café' > 'inbox/first note'
        printf 'beta' > inbox/second
        ts /tools/report.ts && cat report.txt
      `);

      expectResult(result, "BETA (4 bytes)\nCAFÉ (5 bytes)");
    }),
    layer,
  ));

test("ts checks imported code before any write, even in a project that skips checking", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/tsconfig.json", bytes('{"compilerOptions":{"noCheck":true}}'));
      yield* fs.write("/main.ts", bytes('import "./publish.ts";'));
      yield* fs.write(
        "/publish.ts",
        bytes(`
          await fs.writeTextFile("release.txt", "new");
          const contents: string = await fs.readFile("release.txt");
          console.log(contents);
        `),
      );

      const result = yield* Bash.runShell("printf stable > release.txt && ts main.ts");

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(text(result.stdout)).toContain("publish.ts");
      expect(text(result.stdout)).toContain("Uint8Array");
      expectResult(yield* Bash.runShell("cat release.txt"), "stable");
    }),
    layer,
  ));
