import { resolve } from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { FileHandleEnv, FileSystemEnv, type FileSystemError, type ProcessEnv } from "@trajs/env";
import { Bash, type Command, type EnvirtError } from "@trajs/envirt";
import { Context, Effect, FileSystem, Layer, type Scope, type Stdio } from "effect";
import type { PlatformError } from "effect/PlatformError";

import * as Wasi from "#/internal/wasi.ts";

type Files = FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv;

type Provided = ProcessEnv.ProcessEnv | Stdio.Stdio | Scope.Scope;

const host = Layer.merge(NodeFileSystem.layer, NodePath.layer);

export const layer = <const R extends ReadonlyArray<unknown> = readonly []>(options?: {
  readonly wasm?: Readonly<Record<string, string>> | undefined;
  readonly commands?: { readonly [K in keyof R]: Command.Command<R[K]> } | undefined;
  readonly tempDirectory?: string | undefined;
}): Layer.Layer<
  Files | ProcessEnv.ProcessEnv,
  PlatformError | FileSystemError | EnvirtError,
  Exclude<Exclude<R[number], Provided>, Files>
> =>
  Effect.gen(function* () {
    const platform = yield* host.pipe(Layer.build);
    const fs = Context.get(platform, FileSystem.FileSystem);

    const root = yield* fs.makeTempDirectoryScoped({
      directory: options?.tempDirectory === undefined ? undefined : resolve(options.tempDirectory),
      prefix: "envirt-",
    });

    const files = Layer.merge(
      FileSystemEnv.layerHostDir(root),
      FileHandleEnv.layerHostDir(root),
    ).pipe(Layer.provide(Layer.succeedContext(platform)));

    const wasm = yield* Wasi.make(root, options?.wasm).pipe(Effect.provideContext(platform));

    const commands: Array<Command.Command<R[number] | FileSystemEnv.FileSystemEnv>> = [
      ...(options?.commands ?? []),
      ...wasm,
    ];

    return Bash.layer({ commands }).pipe(Layer.provideMerge(files));
  }).pipe(Layer.unwrap);
