import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { posix } from "node:path";

import { FileSystemEnv } from "@trajs/env";
import { Bash, Command } from "@trajs/envirt";
import { Effect } from "effect";
import { EvalFlags, QuickJS } from "quickjs-wasi";
import { expect, test } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

const { resolve } = createRequire(import.meta.url);
const tsc = resolve("@typescript/typescript-wasip1-wasm/lib/tsc.wasm");
const quickjs = resolve("quickjs-wasi/quickjs.wasm");

const layer = NodeBash.layer({ commands: [Command.wasm("tsc", tsc)] });

const tsconfig = JSON.stringify(
  {
    compilerOptions: {
      strict: true,
      target: "es2023",
      module: "esnext",
      moduleResolution: "bundler",
      allowImportingTsExtensions: true,
      rewriteRelativeImportExtensions: true,
      outDir: "dist",
      noEmitOnError: true,
    },
    include: ["*.ts"],
  },
  null,
  2,
);

const runJs = (sources: ReadonlyMap<string, string>, entry: string): Effect.Effect<string> =>
  Effect.promise(async () => {
    const output: Array<string> = [];

    const vm = await QuickJS.create({
      wasm: readFileSync(quickjs),
      moduleLoader: {
        normalize: (base: string, specifier: string) =>
          specifier.startsWith(".") ? posix.join(posix.dirname(base), specifier) : specifier,
        load: (name: string) => {
          const source = sources.get(name);

          if (source === undefined) throw new Error(`Unknown module ${name}`);

          return source;
        },
      },
    });

    try {
      const consoleObject = vm.newObject();

      vm.setProp(
        consoleObject,
        "log",
        vm.newFunction("log", (...args) => {
          output.push(args.map((arg) => String(vm.dump(arg))).join(" ") + "\n");

          return vm.undefined;
        }),
      );
      vm.setProp(vm.global, "console", consoleObject);

      const promise = vm.evalCode(sources.get(entry) ?? "", entry, EvalFlags.TYPE_MODULE);

      vm.executePendingJobs();

      const result = await vm.resolvePromise(promise);

      if ("error" in result) throw new Error(String(vm.dump(result.error)));

      return output.join("");
    } finally {
      vm.dispose();
    }
  });

test("tsc rejects a type error and emits nothing", () =>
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
        bytes(
          "export type Row = { id: number; name: string };\n" +
            "export const label = (row: Row): string => `${row.id}:${row.name}`;\n",
        ),
      );
      yield* fs.write(
        "/work/main.ts",
        bytes(
          'import { label } from "./format.ts";\n' +
            'const rows: Array<{ id: number; name: string }> = [{ id: 1, name: "alpha" }];\n' +
            'console.log(rows.map(label).join(","));\n',
        ),
      );

      expectResult(yield* Bash.runShell("cd /work && tsc"), "");

      const sources = new Map([
        ["/work/dist/main.js", text(yield* FileSystemEnv.readFile("/work/dist/main.js"))],
        ["/work/dist/format.js", text(yield* FileSystemEnv.readFile("/work/dist/format.js"))],
      ]);

      expect(yield* runJs(sources, "/work/dist/main.js")).toBe("1:alpha\n");
    }),
    layer,
  ));
