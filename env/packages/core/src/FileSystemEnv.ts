import {
  ByteSize,
  Context,
  Effect,
  FileSystem as EffectFileSystem,
  Layer,
  Option,
  Path,
  Stream,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

import { FileSystemError } from "#/FileSystemError.ts";
import type { Entry, EntryType, Info } from "#/FileSystemTypes.ts";
import { makeMemory } from "#/internal/file-system-env.ts";
import * as internal from "#/internal/file-system-error.ts";

export interface FileSystemEnv {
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

export const FileSystemEnv = Context.Service<FileSystemEnv, FileSystemEnv>()(
  "@trajs/env/FileSystemEnv",
);

const entryTypeOf = (type: EffectFileSystem.File.Type): EntryType =>
  type === "Directory" ? "directory" : "file";

type ResolveMode = "existing" | "create" | "entry";

const makeHost = (
  host: EffectFileSystem.FileSystem,
  resolve: (path: string, mode: ResolveMode) => Effect.Effect<string, FileSystemError>,
): FileSystemEnv => {
  const run = <A>(
    path: string,
    mode: ResolveMode,
    f: (file: string) => Effect.Effect<A, PlatformError>,
  ) =>
    resolve(path, mode).pipe(
      Effect.flatMap((file) => f(file).pipe(Effect.mapError(internal.errorOf(path)))),
    );

  return {
    stat: (path) =>
      run(path, "existing", host.stat).pipe(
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
      run(path, "existing", host.readDirectoryEntries).pipe(
        Effect.map((entries) =>
          entries.map((entry) => ({ name: entry.name, type: entryTypeOf(entry.type) })),
        ),
      ),
    makeDirectory: (path, options) =>
      run(path, "create", (file) => host.makeDirectory(file, options)),
    remove: (path, options) => run(path, "entry", (file) => host.remove(file, options)),
    rename: Effect.fnUntraced(function* (from, to) {
      const source = yield* resolve(from, "entry");
      const target = yield* resolve(to, "entry");

      return yield* host
        .rename(source, target)
        .pipe(Effect.mapError((error) => FileSystemError.failed(from, error)));
    }),
    read: Effect.fnUntraced(function* (path) {
      const file = yield* resolve(path, "existing");

      return host.stream(file).pipe(Stream.mapError(internal.errorOf(path)));
    }, Stream.unwrap),
    write: (path, data) => run(path, "create", (file) => host.writeFile(file, data)),
  };
};

export const layer: Layer.Layer<FileSystemEnv, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileSystemEnv,
  EffectFileSystem.FileSystem.useSync((host) => makeHost(host, Effect.succeed)),
);

const resolveIn = (host: EffectFileSystem.FileSystem, paths: Path.Path, root: string) =>
  Effect.fnUntraced(function* (path: string, mode: ResolveMode) {
    const file = Option.getOrUndefined(paths.resolveWithin(root, path.replace(/^\/+/, "")));

    if (file === undefined || path.includes("\0")) return yield* FileSystemError.invalidPath(path);

    if (mode === "entry" && paths.relative(root, file) === "") {
      return yield* FileSystemError.invalidPath(path);
    }

    // Rename and remove act on the entry itself, without following its final symlink.
    let existing = mode === "entry" ? paths.dirname(file) : file;

    // Stop at dangling symlinks too, so realPath fails before a write can follow one.
    while (mode === "create" && existing !== root) {
      const found = yield* host.lstat(existing).pipe(
        Effect.as(true),
        Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
        Effect.mapError(internal.errorOf(path)),
      );

      if (found) break;

      existing = paths.dirname(existing);
    }

    const real = yield* host.realPath(existing).pipe(Effect.mapError(internal.errorOf(path)));

    if (real === existing) return file;

    if (Option.isNone(paths.resolveWithin(root, paths.relative(root, real)))) {
      return yield* FileSystemError.permissionDenied(path);
    }

    return paths.join(real, paths.relative(existing, file));
  });

export const layerHostDir = (
  directory: string,
): Layer.Layer<FileSystemEnv, FileSystemError, EffectFileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    FileSystemEnv,
    Effect.gen(function* () {
      const host = yield* EffectFileSystem.FileSystem;
      const paths = yield* Path.Path;

      if (!directory || directory.includes("\0")) {
        return yield* FileSystemError.invalidPath(directory);
      }

      const errorOf = internal.errorOf(directory);
      const root = yield* host.realPath(directory).pipe(Effect.mapError(errorOf));
      const info = yield* host.stat(root).pipe(Effect.mapError(errorOf));

      if (info.type !== "Directory") {
        return yield* FileSystemError.typeMismatch(directory, "directory");
      }

      return makeHost(host, resolveIn(host, paths, root));
    }),
  );

export const layerMemory: Layer.Layer<FileSystemEnv> = Layer.effect(FileSystemEnv, makeMemory);

export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.use((fileSystem) => fileSystem.stat(path)).pipe(
    Effect.as(true),
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
  );

export const read = (path: string): Stream.Stream<Uint8Array, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.useSync((fileSystem) => fileSystem.read(path)).pipe(Stream.unwrap);

export const readFile = (path: string): Effect.Effect<Uint8Array, FileSystemError, FileSystemEnv> =>
  read(path).pipe(Stream.mkUint8Array);
