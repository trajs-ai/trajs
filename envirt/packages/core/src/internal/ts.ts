import { resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import { js } from "#/internal/js.ts";
import * as Temp from "#/internal/temp.ts";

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

type Run = Command.Run<Command.Wasi | FileSystemEnv.FileSystemEnv>;

export const typescript = (compile: Run): Run =>
  Effect.fnUntraced(
    function* (invocation) {
      const [entry] = invocation.args;

      if (invocation.args.length !== 1 || !entry.endsWith(".ts") || entry.endsWith(".d.ts"))
        return yield* diagnostic("ts", "usage: ts <file.ts>", 2);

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

      const status = yield* compile({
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

      return yield* js({ ...invocation, args: [path.slice(0, -3) + ".js"], outDir });
    },
    Effect.catchTag("FileSystemError", (error) => diagnostic("ts", error.message)),
  );
