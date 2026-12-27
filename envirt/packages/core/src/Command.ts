import { resolve } from "node:path/posix";
import { fileURLToPath } from "node:url";

import { FileSystemEnv, FileSystemError, type ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope, type Stdio, type Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { EnvirtError } from "#/EnvirtError.ts";
import * as Cli from "#/internal/cli.ts";
import * as internal from "#/internal/command.ts";
import * as Javascript from "#/internal/js.ts";
import * as Temp from "#/internal/temp.ts";

export interface Invocation {
  readonly args: ReadonlyArray<string>;
  readonly directory: string;
  readonly environment: Readonly<Record<string, string>>;
}

export type Run<R = never> = (
  invocation: Invocation,
) => Effect.Effect<
  number,
  PlatformError | FileSystemError | ProcessEnv.ProcessError | EnvirtError,
  Stdio.Stdio | Scope.Scope | R
>;

export interface Command<R = never> {
  readonly name: string;
  readonly run: Run<R>;
}

export const make = <
  const Dependencies extends ReadonlyArray<Context.Key<unknown, unknown>> = readonly [],
>(
  name: string,
  options: {
    readonly dependencies?: Dependencies | undefined;
    readonly run: Run<NoInfer<Context.Service.Identifier<Dependencies[number]>>>;
  },
): Command<Context.Service.Identifier<Dependencies[number]>> => ({
  name,
  run: options.run,
});

export class Wasi extends Context.Service<
  Wasi,
  {
    readonly run: (
      name: string,
      path: string,
      invocation: Invocation,
    ) => Effect.Effect<number, PlatformError | ProcessEnv.ProcessError, Stdio.Stdio | Scope.Scope>;
  }
>()("@trajs/envirt/Command/Wasi") {}

const executable = (
  name: string,
  path: () => string,
): Command<Wasi | FileSystemEnv.FileSystemEnv> =>
  make(name, {
    dependencies: [Wasi, FileSystemEnv.FileSystemEnv],
    run: Effect.fnUntraced(function* (invocation) {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      if ((yield* fs.stat(invocation.directory)).type !== "directory")
        return yield* FileSystemError.typeMismatch(invocation.directory, "directory");

      const wasi = yield* Wasi;

      return yield* wasi.run(name, path(), invocation);
    }),
  });

export const wasm = (name: string, path: string) => executable(name, () => path);

export const write: <E = never, R = never>(
  data: string | Uint8Array | Stream.Stream<string | Uint8Array, E, R>,
  options?: {
    readonly stream?: "stdout" | "stderr" | undefined;
  },
) => Effect.Effect<void, PlatformError | E, Stdio.Stdio | R> = Cli.write;

const bundled = (name: string, module = name) =>
  executable(name, () => fileURLToPath(new URL(`../wasm/${module}.wasm`, import.meta.url)));

const dependency = (name: string, specifier: string) =>
  executable(name, () => fileURLToPath(import.meta.resolve(specifier)));

const uutils = (name: "cut" | "sort" | "uniq") => {
  const command = bundled(name, "coreutils");

  return make(name, {
    dependencies: [Wasi, FileSystemEnv.FileSystemEnv],
    run: (invocation) => command.run(internal.operands(name, invocation)),
  });
};

const tsc = dependency("tsc", "@typescript/typescript-wasip1-wasm/lib/tsc.wasm");

const globals = new TextEncoder().encode(`
declare var fs: {
  readFile(path: string): Promise<Uint8Array>;
  readTextFile(path: string): Promise<string>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  writeTextFile(path: string, data: string): Promise<void>;
  mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
  makeTempFile(options?: { dir?: string; prefix?: string; suffix?: string }): Promise<string>;
  makeTempDir(options?: { dir?: string; prefix?: string; suffix?: string }): Promise<string>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  readDir(path: string): AsyncIterable<{ name: string; isFile: boolean; isDirectory: boolean }>;
  stat(path: string): Promise<{ isFile: boolean; isDirectory: boolean; size: number; mtime: Date | null }>;
};
`);

const ts = make("ts", {
  dependencies: [Wasi, FileSystemEnv.FileSystemEnv],
  run: Effect.fnUntraced(
    function* (invocation) {
      const [entry] = invocation.args;

      if (invocation.args.length !== 1 || !entry.endsWith(".ts") || entry.endsWith(".d.ts"))
        return yield* Cli.diagnostic("ts", "usage: ts <file.ts>", 2);

      const fs = yield* FileSystemEnv.FileSystemEnv;
      const path = resolve(invocation.directory, entry);

      const outDir = yield* Effect.acquireRelease(
        Temp.create(fs, invocation.directory, {
          type: "directory",
          parent: resolve(invocation.directory, Temp.directory(invocation.environment)),
          prefix: ".ts-",
        }),
        (dir) => fs.remove(dir, { recursive: true }).pipe(Effect.orDie),
      );

      const declarations = outDir + "/globals.d.ts";

      yield* fs.write(declarations, globals);

      const status = yield* tsc.run({
        ...invocation,
        args: [
          "--ignoreConfig",
          "--strict",
          "--noEmitOnError",
          "--target",
          "es2023",
          "--module",
          "esnext",
          "--moduleDetection",
          "force",
          "--rewriteRelativeImportExtensions",
          "--rootDir",
          "/",
          "--outDir",
          outDir,
          declarations,
          path,
        ],
      });

      if (status !== 0) return status;

      return yield* Javascript.js({ ...invocation, args: [path.slice(0, -3) + ".js"], outDir });
    },
    Effect.catchTag("FileSystemError", (error) => Cli.diagnostic("ts", error.message)),
  ),
});

export const coreutils: ReadonlyArray<Command<Wasi | FileSystemEnv.FileSystemEnv>> = [
  make("head", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.slice("head") }),
  make("tail", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.slice("tail") }),
  make("wc", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.wc }),
  uutils("cut"),
  uutils("sort"),
  bundled("tr", "coreutils"),
  uutils("uniq"),
  bundled("diff", "diffutils"),
  bundled("grep"),
  bundled("rg"),
  bundled("sed"),
  tsc,
  ts,
  make("js", { dependencies: [FileSystemEnv.FileSystemEnv], run: Javascript.js }),
];
