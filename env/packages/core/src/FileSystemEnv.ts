import { ByteSize, Context, Effect, FileSystem as EffectFileSystem, Layer, Stream } from "effect";

import { FileSystemError } from "#/FileSystemError.ts";
import type { Entry, EntryType, Info } from "#/FileSystemTypes.ts";
import { makeMemory } from "#/internal/file-system-env.ts";
import * as internal from "#/internal/file-system-error.ts";

export interface FileSystem {
  readonly stat: (path: string) => Effect.Effect<Info, FileSystemError>;

  readonly readDirectory: (path: string) => Effect.Effect<ReadonlyArray<Entry>, FileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
    },
  ) => Effect.Effect<void, FileSystemError>;

  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
    },
  ) => Effect.Effect<void, FileSystemError>;

  readonly rename: (from: string, to: string) => Effect.Effect<void, FileSystemError>;

  readonly read: (path: string) => Stream.Stream<Uint8Array, FileSystemError>;

  readonly write: (path: string, data: Uint8Array) => Effect.Effect<void, FileSystemError>;
}

export const FileSystem = Context.Service<FileSystem, FileSystem>()("@trajs/env/FileSystem");

const entryTypeOf = (type: EffectFileSystem.File.Type): EntryType =>
  type === "Directory" ? "directory" : "file";

export const layer: Layer.Layer<FileSystem, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileSystem,
  Effect.gen(function* () {
    const host = yield* EffectFileSystem.FileSystem;

    return {
      stat: (path) =>
        host.stat(path).pipe(
          Effect.mapError(internal.errorOf(path)),
          Effect.map((info) => {
            const type = entryTypeOf(info.type);

            return {
              type,
              size: type === "directory" ? 0 : ByteSize.toNumberUnsafe(info.size),
              modifiedAt: info.mtime,
            };
          }),
        ),
      readDirectory: (path) =>
        host.readDirectoryEntries(path).pipe(
          Effect.mapError(internal.errorOf(path)),
          Effect.map((entries) =>
            entries.map((entry) => ({ name: entry.name, type: entryTypeOf(entry.type) })),
          ),
        ),
      makeDirectory: (path, options) =>
        host.makeDirectory(path, options).pipe(Effect.mapError(internal.errorOf(path))),
      remove: (path, options) =>
        host.remove(path, options).pipe(Effect.mapError(internal.errorOf(path))),
      rename: (from, to) =>
        host.rename(from, to).pipe(Effect.mapError((error) => FileSystemError.failed(from, error))),
      read: (path) => host.stream(path).pipe(Stream.mapError(internal.errorOf(path))),
      write: (path, data) =>
        host.writeFile(path, data).pipe(Effect.mapError(internal.errorOf(path))),
    };
  }),
);

export const layerMemory: Layer.Layer<FileSystem> = Layer.effect(FileSystem, makeMemory);

export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystem> =>
  FileSystem.use((fileSystem) => fileSystem.stat(path)).pipe(
    Effect.as(true),
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
  );

export const read = (path: string): Stream.Stream<Uint8Array, FileSystemError, FileSystem> =>
  FileSystem.useSync((fileSystem) => fileSystem.read(path)).pipe(Stream.unwrap);

export const readFile = (path: string): Effect.Effect<Uint8Array, FileSystemError, FileSystem> =>
  read(path).pipe(Stream.mkUint8Array);
