import type { LazyWorkspaceClient } from "@cloudflare/computer";
import { FileSystemEnv, type FileSystemTypes } from "@trajs/env";
import { Effect, Layer, Option, Stream } from "effect";

import { errorOf } from "#/internal/file-system-error.ts";

const entryTypeOf = (isDirectory: boolean): FileSystemTypes.EntryType =>
  isDirectory ? "directory" : "file";

const run = <A>(path: string, f: () => Promise<A>) =>
  Effect.tryPromise({ try: f, catch: errorOf(path) });

export const make = (fs: LazyWorkspaceClient["fs"]): FileSystemEnv.FileSystemEnv => ({
  stat: (path) =>
    run(path, () => fs.stat(path)).pipe(
      Effect.map((info) => ({
        type: entryTypeOf(info.isDirectory),
        size: info.isDirectory ? 0 : info.size,
        modifiedAt: Option.some(new Date(info.mtime)),
      })),
    ),
  readDirectory: (path) =>
    run(path, () => fs.readdir(path)).pipe(
      Effect.map((entries) =>
        entries.map((entry) => ({ name: entry.name, type: entryTypeOf(entry.isDirectory) })),
      ),
    ),
  createFile: (path, options) =>
    run(path, () => fs.writeFile(path, new Uint8Array(), { exclusive: true, mode: options?.mode })),
  makeDirectory: (path, options) =>
    path === "/" && options?.recursive ? Effect.void : run(path, () => fs.mkdir(path, options)),
  remove: (path, options) => run(path, () => fs.rm(path, options)),
  rename: (from, to) => run(from, () => fs.rename(from, to)),
  read: Effect.fnUntraced(function* (path) {
    const stream = yield* run(path, () => fs.readFile(path));

    return Stream.fromReadableStream({ evaluate: () => stream, onError: errorOf(path) });
  }, Stream.unwrap),
  write: (path, data) => run(path, () => fs.writeFile(path, data)),
});

export const layer = (fs: LazyWorkspaceClient["fs"]): Layer.Layer<FileSystemEnv.FileSystemEnv> =>
  Layer.succeed(FileSystemEnv.FileSystemEnv, make(fs));
