import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FileSystemEnv } from "@trajs/env";
import { NodeFileSystemEnv } from "@trajs/env-platform-node";
import { Effect, Layer, Option, Stream } from "effect";

import { handlers, plugin } from "#/ToolPlugin.ts";

// Mirrors the codex harness: relative paths in a patch resolve against a
// temporary working directory instead of the test process working directory.
const rootedFileSystem = (root: string): Layer.Layer<FileSystemEnv.FileSystemEnv> =>
  Layer.effect(
    FileSystemEnv.FileSystemEnv,
    Effect.gen(function* () {
      const base = yield* FileSystemEnv.FileSystemEnv;
      const resolve = (path: string): string => (path.startsWith("/") ? path : join(root, path));

      return {
        stat: (path) => base.stat(resolve(path)),
        readDirectory: (path) => base.readDirectory(resolve(path)),
        createFile: (path, options) => base.createFile(resolve(path), options),
        makeDirectory: (path, options) => base.makeDirectory(resolve(path), options),
        remove: (path, options) => base.remove(resolve(path), options),
        rename: (from, to) => base.rename(resolve(from), resolve(to)),
        read: (path) => base.read(resolve(path)),
        write: (path, data) => base.write(resolve(path), data),
      } satisfies FileSystemEnv.FileSystemEnv;
    }),
  ).pipe(Layer.provide(NodeFileSystemEnv.layerFileSystem));

export interface PatchOutcome {
  readonly isFailure: boolean;
  readonly message: string;
}

export const applyPatch = (root: string, patch: string): Promise<PatchOutcome> =>
  Effect.gen(function* () {
    const handled = yield* plugin;

    const stream = yield* handled.handle("@trajs/harness-apply-patch/apply-patch/apply_patch", {
      _version: "1.0.0",
      patch,
    });

    const last = yield* stream.pipe(Stream.runLast);

    // SAFETY: the handler always emits a final result.
    const { isFailure, encodedResult } = Option.getOrThrow(last);

    // SAFETY: both the success and failure schemas of `apply_patch` carry `message`.
    const { message } = encodedResult as { readonly message: string };

    return { isFailure, message };
  }).pipe(Effect.provide(Layer.merge(handlers, rootedFileSystem(root))), Effect.runPromise);

const temporaryPrefix = join(tmpdir(), "apply-patch-");

export const withTempDir = async <A>(run: (dir: string) => Promise<A>): Promise<A> => {
  const dir = await mkdtemp(temporaryPrefix);

  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

export const snapshotDirectory = async (
  root: string,
  dir = root,
  entries: Map<string, string> = new Map(),
): Promise<Map<string, string>> => {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const relative = path.slice(root.length + 1);

    if (entry.isDirectory()) {
      entries.set(relative, "<dir>");
      await snapshotDirectory(root, path, entries);
    } else if (entry.isFile()) {
      entries.set(relative, await readFile(path, "utf8"));
    }
  }

  return entries;
};
