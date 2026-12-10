import {
  ByteSize,
  Bytes,
  Context,
  Effect,
  FileSystem as EffectFileSystem,
  Layer,
  Option,
  Sink,
  Stream,
} from "effect";

import { FileSystemError } from "#/FileSystemError.ts";
import * as internal from "#/internal/file-system-error.ts";

// A path names a file or a directory, and the abstraction has no other kinds, so
// a link or a device states a file.
export type EntryType = "file" | "directory";

export interface Entry {
  readonly name: string;
  readonly type: EntryType;
}

// A directory holds no bytes of its own, so it states a size of 0. A platform
// that reports no modification time states `Option.none()`.
export interface Info {
  readonly type: EntryType;
  readonly size: number;
  readonly modifiedAt: Option.Option<Date>;
}

export interface FileSystem {
  readonly stat: (path: string) => Effect.Effect<Info, FileSystemError>;

  readonly readDirectory: (path: string) => Effect.Effect<ReadonlyArray<Entry>, FileSystemError>;

  // A recursive creation creates the parents it needs and accepts an existing
  // directory. Without it, a missing parent and an existing path both fail.
  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
    },
  ) => Effect.Effect<void, FileSystemError>;

  // Without `recursive`, a directory is removed only when it is empty.
  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
    },
  ) => Effect.Effect<void, FileSystemError>;

  readonly rename: (from: string, to: string) => Effect.Effect<void, FileSystemError>;

  readonly read: (path: string) => Stream.Stream<Uint8Array, FileSystemError>;

  // A write replaces whatever the path held.
  readonly write: (path: string) => Sink.Sink<void, Uint8Array, never, FileSystemError>;
}

export const FileSystem = Context.Service<FileSystem, FileSystem>()("@trajs/env/FileSystem");

const entryTypeOf = (type: EffectFileSystem.File.Type): EntryType =>
  type === "Directory" ? "directory" : "file";

// A host provides effect's `FileSystem`, and this layer adapts it to the
// abstraction.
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
      // A rename failure can name either path, so it stays unnamed and keeps the
      // platform error.
      rename: (from, to) =>
        host.rename(from, to).pipe(Effect.mapError((error) => FileSystemError.failed(from, error))),
      read: (path) => host.stream(path).pipe(Stream.mapError(internal.errorOf(path))),
      write: (path) => host.sink(path).pipe(Sink.mapError(internal.errorOf(path))),
    };
  }),
);

// An absent path answers `false`, and every other failure still fails.
export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystem> =>
  FileSystem.use((fileSystem) => fileSystem.stat(path)).pipe(
    Effect.as(true),
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
  );

// A stream and a sink settle the service when they run, so a caller passes the
// service to the run rather than to the call that states the path.
export const read = (path: string): Stream.Stream<Uint8Array, FileSystemError, FileSystem> =>
  FileSystem.use((fileSystem) => Effect.succeed(fileSystem.read(path))).pipe(Stream.unwrap);

export const write = (
  path: string,
): Sink.Sink<void, Uint8Array, never, FileSystemError, FileSystem> =>
  FileSystem.use((fileSystem) => Effect.succeed(fileSystem.write(path))).pipe(Sink.unwrap);

// The bytes of a whole file, for a reader that holds all of them at once.
export const readFile = (path: string): Effect.Effect<Uint8Array, FileSystemError, FileSystem> =>
  read(path).pipe(Stream.runCollect, Effect.map(Bytes.concat));

export const writeFile = (
  path: string,
  data: Uint8Array,
): Effect.Effect<void, FileSystemError, FileSystem> => Stream.run(Stream.make(data), write(path));
