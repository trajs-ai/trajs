import { type FileSystemEnv, type ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Data, Effect, Layer, type Scope, type Stdio } from "effect";

import type * as Command from "#/Command.ts";
import { type Dependencies, registry } from "#/internal/command.ts";
import * as internal from "#/internal/memenv.ts";

export type Env =
  | FileSystemEnv.FileSystemEnv
  | ObjectStorageEnv.ObjectStorageEnv
  | ProcessEnv.ProcessEnv;

export class SandboxError extends Data.TaggedError("SandboxError")<{
  readonly cause: unknown;
}> {}

export class ConfigurationError extends Data.TaggedError("ConfigurationError")<{
  readonly message: string;
}> {}

export type Sandbox = Context.Context<Env>;

type CreateOptions = Record<PropertyKey, never>;

export interface Memenv {
  readonly create: (options?: CreateOptions) => Effect.Effect<Sandbox, SandboxError, Scope.Scope>;
}

export const Memenv = Context.Service<Memenv, Memenv>()("@trajs/env-memenv/Memenv");

export const layer = <const R extends ReadonlyArray<unknown> = readonly []>(options?: {
  readonly commands?: { readonly [K in keyof R]: Command.Command<R[K]> } | undefined;
}): Layer.Layer<Memenv, ConfigurationError, Exclude<R[number], Env | Stdio.Stdio | Scope.Scope>> =>
  Layer.effect(
    Memenv,
    Effect.gen(function* () {
      const services = yield* Effect.context<Dependencies<R[number]>>();

      const commands = yield* registry<R[number]>(options?.commands ?? []).pipe(
        Effect.mapError((message) => new ConfigurationError({ message })),
      );

      return {
        create: (_options?: CreateOptions) =>
          internal
            .open(commands, services)
            .pipe(Effect.mapError((cause) => new SandboxError({ cause }))),
      };
    }),
  );

export const runShell = (
  script: string,
  options?: {
    readonly shell?: string | undefined;
    readonly directory?: string | undefined;
    readonly environment?: Readonly<Record<string, string>> | undefined;
  },
): Effect.Effect<ProcessEnv.Result, ProcessEnv.ProcessError, ProcessEnv.ProcessEnv> =>
  ProcessEnv.run({
    program: options?.shell ?? "bash",
    args: ["-c", script],
    directory: options?.directory,
    environment: options?.environment,
  });
