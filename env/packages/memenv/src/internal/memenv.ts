import { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope } from "effect";

import type { Dependencies, Registry } from "#/internal/command.ts";
import * as Process from "#/internal/process.ts";
import * as Storage from "#/internal/storage.ts";
import type { Env } from "#/Memenv.ts";

export const open = <R>(
  commands: Registry<R>,
  services: Context.Context<Dependencies<R>>,
): Effect.Effect<Context.Context<Env>, Effect.Error<typeof Storage.open>, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;

    const { files, objects } = yield* Storage.open;

    const env = Context.make(FileSystemEnv.FileSystemEnv, files.fs).pipe(
      Context.add(ObjectStorageEnv.ObjectStorageEnv, objects),
    );

    const context = Context.add(services, Storage.Storage, files);
    const process = Process.make(commands, context, env, scope);

    return Context.add(env, ProcessEnv.ProcessEnv, process);
  });
