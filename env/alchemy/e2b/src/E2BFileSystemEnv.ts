import type { EntryInfo, SandboxOperations } from "@alchemy.run/e2b";
import { FileSystemEnv, type FileSystemTypes } from "@trajs/env";
import { FileSystemError } from "@trajs/env/FileSystemError";
import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Layer, Option, Stream } from "effect";

import * as internal from "#/internal/file-system-error.ts";
import { inSandbox } from "#/internal/sandbox.ts";

const entryTypeOf = (entry: EntryInfo): FileSystemTypes.EntryType =>
  entry.type === "FILE_TYPE_DIRECTORY" ? "directory" : "file";

const entryOf = (entry: EntryInfo): FileSystemTypes.Entry => ({
  name: entry.name,
  type: entryTypeOf(entry),
});

const infoOf = (entry: EntryInfo): FileSystemTypes.Info => {
  const type = entryTypeOf(entry);

  return {
    type,
    size: type === "directory" ? 0 : Number(entry.size),
    modifiedAt:
      entry.modifiedTime === undefined ? Option.none() : Option.some(new Date(entry.modifiedTime)),
  };
};

const make = (
  sandbox: SandboxOperations,
  runtime: BaseRuntimeContext,
): FileSystemEnv.FileSystemEnv => ({
  stat: (path) =>
    inSandbox(runtime, sandbox.files.stat(path)).pipe(
      Effect.mapError(internal.errorOf(path)),
      Effect.map(infoOf),
    ),
  readDirectory: (path) =>
    inSandbox(runtime, sandbox.files.list(path, { depth: 1 })).pipe(
      Effect.mapError(internal.errorOf(path)),
      Effect.map((entries) => entries.map(entryOf)),
    ),
  makeDirectory: (path, options) =>
    inSandbox(runtime, sandbox.files.makeDir(path)).pipe(
      Effect.mapError(internal.errorOf(path)),
      Effect.catchReason("FileSystemError", "FileSystemAlreadyExists", () =>
        options?.recursive === true
          ? Effect.void
          : Effect.fail(FileSystemError.alreadyExists(path)),
      ),
    ),
  remove: (path) =>
    inSandbox(runtime, sandbox.files.remove(path)).pipe(Effect.mapError(internal.errorOf(path))),
  rename: (from, to) =>
    inSandbox(runtime, sandbox.files.move(from, to)).pipe(
      Effect.mapError(internal.errorOf(from)),
      Effect.asVoid,
    ),
  read: (path) =>
    Stream.fromEffect(
      inSandbox(runtime, sandbox.files.read(path)).pipe(Effect.mapError(internal.errorOf(path))),
    ),
  write: (path, data) =>
    inSandbox(runtime, sandbox.files.write(path, data)).pipe(
      Effect.mapError(internal.errorOf(path)),
    ),
});

export const layer = (
  sandbox: SandboxOperations,
): Layer.Layer<FileSystemEnv.FileSystemEnv, never, RuntimeContext> =>
  Layer.effect(
    FileSystemEnv.FileSystemEnv,
    Effect.map(RuntimeContext, (runtime) => make(sandbox, runtime)),
  );
