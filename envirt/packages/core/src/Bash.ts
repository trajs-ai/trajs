import { type FileHandleEnv, type FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect, Layer, type Scope, type Stdio } from "effect";

import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import * as internal from "#/internal/bash.ts";

export const layer = <const R extends ReadonlyArray<unknown> = readonly []>(options?: {
  readonly commands?: { readonly [K in keyof R]: Command.Command<R[K]> } | undefined;
}): Layer.Layer<
  ProcessEnv.ProcessEnv,
  EnvirtError,
  | FileSystemEnv.FileSystemEnv
  | FileHandleEnv.FileHandleEnv
  | Exclude<R[number], ProcessEnv.ProcessEnv | Stdio.Stdio | Scope.Scope>
> => Layer.effect(ProcessEnv.ProcessEnv, internal.make<R[number]>(options?.commands ?? []));

export const runShell = (
  script: string,
  options?: {
    readonly shell?: string | undefined;
    readonly directory?: string | undefined;
    readonly environment?: Readonly<Record<string, string>> | undefined;
  },
): Effect.Effect<ProcessEnv.Result, EnvirtError, ProcessEnv.ProcessEnv> =>
  ProcessEnv.run({
    program: options?.shell ?? "bash",
    args: ["-c", script],
    directory: options?.directory,
    environment: options?.environment,
  }).pipe(Effect.mapError(EnvirtError.processFailed));
