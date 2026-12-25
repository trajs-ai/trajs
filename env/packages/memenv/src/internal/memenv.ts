import { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope } from "effect";

import type { Dependencies, Registry } from "#/internal/command.ts";
import * as FileSystem from "#/internal/file-system.ts";
import * as ObjectStorage from "#/internal/object-storage.ts";
import * as Process from "#/internal/process.ts";
import * as Storage from "#/internal/storage.ts";
import type { Env, SandboxError } from "#/Memenv.ts";

export const open = <R>(
  commands: Registry<R>,
  services: Context.Context<Dependencies<R>>,
): Effect.Effect<Context.Context<Env>, SandboxError, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const storage = yield* Storage.open;

    const env = Context.make(FileSystemEnv.FileSystem, FileSystem.make(storage)).pipe(
      Context.add(ObjectStorageEnv.ObjectStorage, ObjectStorage.make(storage)),
    );

    const context = Context.merge(services, env).pipe(Context.add(Storage.Storage, storage));
    const process = Process.make(commands, context, scope);

    return Context.add(env, ProcessEnv.Process, process);
  });
