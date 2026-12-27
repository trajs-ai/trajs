import { type FileHandleEnv, type FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, Layer, type Scope, type Stdio } from "effect";

import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import * as internal from "#/internal/bash.ts";

export interface Session {
  readonly spawn: (
    script: string,
  ) => Effect.Effect<ProcessEnv.ProcessHandle, EnvirtError, Scope.Scope>;
  readonly run: (script: string) => Effect.Effect<ProcessEnv.Result, EnvirtError>;
}

type Options = Pick<ProcessEnv.Command, "directory" | "environment">;

export class Sessions extends Context.Service<
  Sessions,
  {
    readonly open: (options?: Options) => Effect.Effect<Session, EnvirtError, Scope.Scope>;
  }
>()("@trajs/envirt/Bash/Sessions") {}

export const openSession = (
  options?: Options,
): Effect.Effect<Session, EnvirtError, Sessions | Scope.Scope> =>
  Sessions.use((sessions) => sessions.open(options));

export const layer = <const R extends ReadonlyArray<unknown> = readonly []>(options?: {
  readonly commands?: { readonly [K in keyof R]: Command.Command<R[K]> } | undefined;
}): Layer.Layer<
  ProcessEnv.ProcessEnv | Sessions,
  EnvirtError,
  | FileSystemEnv.FileSystemEnv
  | FileHandleEnv.FileHandleEnv
  | Exclude<R[number], ProcessEnv.ProcessEnv | Sessions | Stdio.Stdio | Scope.Scope>
> => Layer.effectContext(internal.make<R[number]>(Sessions, options?.commands ?? []));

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
