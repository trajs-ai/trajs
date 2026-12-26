import { Context, Effect, FileSystem as EffectFileSystem, Layer, Option, Path } from "effect";
import type { Scope } from "effect/Scope";

import { FileSystemEnv } from "#/FileSystemEnv.ts";
import { type FileSystemError } from "#/FileSystemError.ts";
import { makeMemory } from "#/internal/file-handle-env.ts";
import * as internal from "#/internal/file-system-error.ts";
import { resolveIn, rootOf } from "#/internal/host-dir.ts";

export type Access = "read" | "write" | "append" | "readWrite";

export type SeekMode = "start" | "current";

export interface File {
  readonly seek: (offset: number, from: SeekMode) => Effect.Effect<void, FileSystemError>;

  readonly read: (size: number) => Effect.Effect<Option.Option<Uint8Array>, FileSystemError>;

  readonly write: (data: Uint8Array) => Effect.Effect<void, FileSystemError>;

  readonly truncate: (length?: number) => Effect.Effect<void, FileSystemError>;
}

export interface FileHandleEnv {
  readonly open: (
    path: string,
    options?: {
      readonly access?: Access | undefined;
    },
  ) => Effect.Effect<File, FileSystemError, Scope>;
}

export const FileHandleEnv = Context.Service<FileHandleEnv, FileHandleEnv>(
  "@trajs/env/FileHandleEnv",
);

const flagOf = (access: Access | undefined): EffectFileSystem.OpenFlag => {
  switch (access) {
    case "write":
      return "w+";
    case "append":
      return "a+";
    case "readWrite":
      return "r+";
    default:
      return "r";
  }
};

const handleOf =
  (path: string) =>
  (file: EffectFileSystem.File): File => ({
    seek: (offset, from) =>
      file.seek(BigInt(offset), from).pipe(Effect.asVoid, Effect.mapError(internal.errorOf(path))),
    read: (size) => file.readAlloc(size).pipe(Effect.mapError(internal.errorOf(path))),
    write: (data) => file.writeAll(data).pipe(Effect.mapError(internal.errorOf(path))),
    truncate: (length) => file.truncate(length).pipe(Effect.mapError(internal.errorOf(path))),
  });

const makeHost = (
  host: EffectFileSystem.FileSystem,
  resolve: (path: string) => Effect.Effect<string, FileSystemError>,
): FileHandleEnv => ({
  open: (path, options) =>
    resolve(path).pipe(
      Effect.flatMap((file) =>
        host
          .open(file, { flag: flagOf(options?.access) })
          .pipe(Effect.mapError(internal.errorOf(path)), Effect.map(handleOf(path))),
      ),
    ),
});

export const layer: Layer.Layer<FileHandleEnv, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileHandleEnv,
  Effect.gen(function* () {
    const host = yield* EffectFileSystem.FileSystem;

    return makeHost(host, Effect.succeed);
  }),
);

export const layerMemory: Layer.Layer<FileHandleEnv, never, FileSystemEnv> = Layer.effect(
  FileHandleEnv,
  makeMemory,
);

export const layerHostDir = (
  directory: string,
): Layer.Layer<FileHandleEnv, FileSystemError, EffectFileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    FileHandleEnv,
    Effect.gen(function* () {
      const host = yield* EffectFileSystem.FileSystem;
      const paths = yield* Path.Path;
      const root = yield* rootOf(host, directory);
      const resolve = resolveIn(host, paths, root);

      return makeHost(host, (path) => resolve(path, "create"));
    }),
  );
