import {
  FileHandleEnv,
  FileSystemEnv,
  type FileSystemError,
  type ProcessEnv,
  type Command as ProcessCommand,
  CommandEnv,
} from "@trajs/env";
import { Context, Effect, FileSystem, Layer, Path, type Scope, type Stdio } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import * as internal from "#/internal/bash.ts";

export interface Session {
  readonly isClosed: Effect.Effect<boolean>;
  readonly spawn: (
    script: string,
  ) => Effect.Effect<ProcessEnv.ProcessHandle, EnvirtError, Scope.Scope>;
  readonly run: (script: string) => Effect.Effect<CommandEnv.Result, EnvirtError>;
}

type SessionOptions = Pick<ProcessCommand, "directory" | "environment">;

export class Sessions extends Context.Service<
  Sessions,
  {
    readonly open: (options?: SessionOptions) => Effect.Effect<Session, EnvirtError, Scope.Scope>;
  }
>()("@trajs/envirt/Bash/Sessions") {}

export const openSession = (
  options?: SessionOptions,
): Effect.Effect<Session, EnvirtError, Sessions | Scope.Scope> =>
  Sessions.use((sessions) => sessions.open(options));

type Files = FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv;

type Provided =
  | ProcessEnv.ProcessEnv
  | CommandEnv.CommandEnv
  | Sessions
  | Stdio.Stdio
  | Scope.Scope;

interface Options<R extends ReadonlyArray<unknown>> {
  readonly commands?: { readonly [K in keyof R]: Command.Command<R[K]> } | undefined;
}

export const layer = <const R extends ReadonlyArray<unknown> = readonly []>(
  options?: Options<R>,
): Layer.Layer<
  ProcessEnv.ProcessEnv | CommandEnv.CommandEnv | Sessions,
  EnvirtError,
  Files | Exclude<R[number], Provided>
> => Layer.effectContext(internal.make<R[number]>(Sessions, options?.commands ?? []));

type Host = FileSystem.FileSystem | Path.Path;

export type HostLayer = <const R extends ReadonlyArray<unknown> = readonly []>(
  options?: Options<R> & { readonly tempDirectory?: string | undefined },
) => Layer.Layer<
  Files | ProcessEnv.ProcessEnv | CommandEnv.CommandEnv | Sessions,
  PlatformError | FileSystemError | EnvirtError,
  Exclude<Exclude<Exclude<R[number], Provided>, Command.Wasi>, Files>
>;

export const makeHostLayer =
  (
    host: Layer.Layer<Host>,
    wasi: (root: string) => Layer.Layer<Command.Wasi, never, Host>,
  ): HostLayer =>
  (options) =>
    Effect.gen(function* () {
      const platform = yield* host.pipe(Layer.build);
      const fs = Context.get(platform, FileSystem.FileSystem);
      const paths = Context.get(platform, Path.Path);
      const directory = options?.tempDirectory;

      const root = yield* fs.makeTempDirectoryScoped({
        directory: directory === undefined ? undefined : paths.resolve(directory),
        prefix: "envirt-",
      });

      const services = Layer.succeedContext(platform);
      const files = Layer.merge(FileSystemEnv.layerHostDir(root), FileHandleEnv.layerHostDir(root));

      return layer(options).pipe(
        Layer.provide(wasi(root).pipe(Layer.provide(services))),
        Layer.provideMerge(files.pipe(Layer.provide(services))),
      );
    }).pipe(Layer.unwrap);

export const runShell = (
  script: string,
  options?: SessionOptions & { readonly shell?: string | undefined },
): Effect.Effect<CommandEnv.Result, EnvirtError, CommandEnv.CommandEnv> =>
  CommandEnv.run({
    program: options?.shell ?? "bash",
    args: ["-c", script],
    directory: options?.directory,
    environment: options?.environment,
  }).pipe(Effect.mapError(EnvirtError.processFailed));
