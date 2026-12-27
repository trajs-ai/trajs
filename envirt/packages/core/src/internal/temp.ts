import { randomInt } from "node:crypto";
import { resolve } from "node:path/posix";

import { type FileSystemEnv, FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Effect, Predicate } from "effect";

import type * as Command from "#/Command.ts";

export const directory = (env: Command.Invocation["environment"]) =>
  env.TMPDIR || env.TMP || env.TEMP || "/tmp";

export const environment = (env: Command.Invocation["environment"] = {}) => {
  const path = directory(env);

  return { TMPDIR: path, TMP: path, TEMP: path, ...env };
};

const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

export const create = (
  fs: FileSystemEnv.FileSystemEnv,
  cwd: string,
  options: {
    readonly type: FileSystemTypes.EntryType;
    readonly parent?: string;
    readonly prefix: string;
    readonly length?: number;
    readonly suffix?: string;
    readonly dryRun?: boolean;
  },
) =>
  Effect.gen(function* () {
    const { type, parent, prefix, length = 10, suffix = "", dryRun } = options;
    let name = parent ? parent + (parent.endsWith("/") ? "" : "/") + prefix : prefix;

    for (let i = 0; i < length; i++) name += alphabet[randomInt(alphabet.length)];

    name += suffix;
    const path = resolve(cwd, name);

    if (dryRun) {
      yield* fs.stat(path).pipe(
        Effect.flatMap(() => Effect.fail(FileSystemError.alreadyExists(path))),
        Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.void),
      );
    } else if (type === "directory") {
      yield* fs.makeDirectory(path, { mode: 0o700 });
    } else {
      if (!fs.createFile)
        return yield* FileSystemError.unavailable(path, "Exclusive file creation is not supported");

      yield* fs.createFile(path, { mode: 0o600 });
    }

    return name;
  }).pipe(
    Effect.retry({
      times: 32,
      while: (error) => Predicate.isTagged(error.reason, "FileSystemAlreadyExists"),
    }),
  );
