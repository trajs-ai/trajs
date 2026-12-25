import type { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { type Context, Effect, type Scope } from "effect";

import type { Dependencies, Registry } from "#/internal/command.ts";
import type { Storage } from "#/internal/storage.ts";

export const make = <R>(
  _commands: Registry<R>,
  _services: Context.Context<
    FileSystemEnv.FileSystem | ObjectStorageEnv.ObjectStorage | Storage | Dependencies<R>
  >,
  _scope: Scope.Scope,
): ProcessEnv.Process => ({
  spawn: () => Effect.die("Process.spawn not implemented"),
});
