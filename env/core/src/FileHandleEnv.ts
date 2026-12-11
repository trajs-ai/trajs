import { Context, Effect, FileSystem as EffectFileSystem, Layer, Option } from "effect";
import type { Scope } from "effect/Scope";

import { type FileSystemError } from "#/FileSystemError.ts";
import * as internal from "#/internal/file-system-error.ts";

export type Access = "read" | "write" | "readWrite";

export type SeekMode = "start" | "current";

// An open file holds a cursor, and every read and write moves it.
export interface File {
  readonly seek: (offset: number, from: SeekMode) => Effect.Effect<void, FileSystemError>;

  // At most `size` bytes at the cursor, and `Option.none()` at the end of the file.
  readonly read: (size: number) => Effect.Effect<Option.Option<Uint8Array>, FileSystemError>;

  readonly write: (data: Uint8Array) => Effect.Effect<void, FileSystemError>;

  // A length states the bytes kept, and without one the file keeps none.
  readonly truncate: (length?: number) => Effect.Effect<void, FileSystemError>;
}

export interface FileHandle {
  // The handle closes with the scope that opened it. Without an access it only
  // reads, and every access but `write` needs the path to exist.
  readonly open: (
    path: string,
    options?: {
      readonly access?: Access | undefined;
    },
  ) => Effect.Effect<File, FileSystemError, Scope>;
}

export const FileHandle = Context.Service<FileHandle, FileHandle>("@trajs/env/FileHandle");

// `r+` is the only flag that writes without truncating, so `readWrite` keeps the
// bytes it finds and emptying a file stays `truncate`. `write` states new content,
// so it takes the read-write flag that also creates a missing path.
const flagOf = (access: Access | undefined): EffectFileSystem.OpenFlag => {
  switch (access) {
    case "write":
      return "w+";
    case "readWrite":
      return "r+";
    default:
      return "r";
  }
};

// A handle states the path that opened it, so its failures name that path.
const handleOf =
  (path: string) =>
  (file: EffectFileSystem.File): File => ({
    seek: (offset, from) =>
      file.seek(BigInt(offset), from).pipe(Effect.asVoid, Effect.mapError(internal.errorOf(path))),
    read: (size) => file.readAlloc(size).pipe(Effect.mapError(internal.errorOf(path))),
    write: (data) => file.writeAll(data).pipe(Effect.mapError(internal.errorOf(path))),
    truncate: (length) => file.truncate(length).pipe(Effect.mapError(internal.errorOf(path))),
  });

// A host provides effect's `FileSystem`, and this layer adapts its handles to the
// abstraction.
export const layer: Layer.Layer<FileHandle, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileHandle,
  Effect.gen(function* () {
    const host = yield* EffectFileSystem.FileSystem;

    return {
      open: (path, options) =>
        host
          .open(path, { flag: flagOf(options?.access) })
          .pipe(Effect.mapError(internal.errorOf(path)), Effect.map(handleOf(path))),
    };
  }),
);
