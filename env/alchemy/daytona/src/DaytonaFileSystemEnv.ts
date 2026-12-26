import type * as Daytona from "@alchemy.run/daytona";
import { FileSystemEnv, type FileSystemTypes } from "@trajs/env";
import { FileSystemError } from "@trajs/env/FileSystemError";
import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Layer, Option, Stream } from "effect";

import * as internal from "#/internal/file-system-error.ts";
import { inSandbox } from "#/internal/sandbox.ts";

type Sandbox = Daytona.DaytonaSandbox | Daytona.ConnectedSandbox;

type FileInfo = Effect.Success<ReturnType<Daytona.SandboxFiles["stat"]>>;

const entryTypeOf = (info: FileInfo): FileSystemTypes.EntryType =>
  info.isDir ? "directory" : "file";

const modifiedAtOf = (info: FileInfo): Option.Option<Date> => {
  const time = Date.parse(info.modifiedAt);

  return Number.isNaN(time) ? Option.none() : Option.some(new Date(time));
};

const entryOf = (info: FileInfo): FileSystemTypes.Entry => ({
  name: info.name,
  type: entryTypeOf(info),
});

const infoOf = (info: FileInfo): FileSystemTypes.Info => {
  const type = entryTypeOf(info);

  return {
    type,
    size: type === "directory" ? 0 : info.size,
    modifiedAt: modifiedAtOf(info),
  };
};

const make = (sandbox: Sandbox, runtime: BaseRuntimeContext): FileSystemEnv.FileSystemEnv => ({
  stat: (path) =>
    inSandbox(runtime, sandbox.files.stat(path)).pipe(
      Effect.mapError(internal.errorOf(path)),
      Effect.map(infoOf),
    ),
  readDirectory: (path) =>
    inSandbox(runtime, sandbox.files.list(path)).pipe(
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
    inSandbox(runtime, sandbox.fs.moveFile({ source: from, destination: to })).pipe(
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
  sandbox: Sandbox,
): Layer.Layer<FileSystemEnv.FileSystemEnv, never, RuntimeContext> =>
  Layer.effect(
    FileSystemEnv.FileSystemEnv,
    Effect.map(RuntimeContext, (runtime) => make(sandbox, runtime)),
  );
