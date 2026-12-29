import {
  ByteSize,
  Context,
  Effect,
  FileSystem as EffectFileSystem,
  Layer,
  Path,
  Stream,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

import { FileSystemError } from "#/FileSystemError.ts";
import type { Entry, EntryType, Info } from "#/FileSystemTypes.ts";
import { makeMemory, memoryFiles } from "#/internal/file-system-env.ts";
import * as internal from "#/internal/file-system-error.ts";
import { type ResolveMode, resolveIn, rootOf } from "#/internal/host-dir.ts";

export interface FileSystemEnv {
  readonly stat: (path: string) => Effect.Effect<Info, FileSystemError>;

  readonly readDirectory: (path: string) => Effect.Effect<ReadonlyArray<Entry>, FileSystemError>;

  readonly createFile: (
    path: string,
    options?: { readonly mode?: number | undefined },
  ) => Effect.Effect<void, FileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly mode?: number | undefined;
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
    createFile: (path, options) =>
      run(path, "create", (file) =>
        host.writeFile(file, new Uint8Array(), { flag: "wx", mode: options?.mode }),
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

export const layerHostDir = (
  directory: string,
): Layer.Layer<FileSystemEnv, FileSystemError, EffectFileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    FileSystemEnv,
    Effect.gen(function* () {
      const host = yield* EffectFileSystem.FileSystem;
      const paths = yield* Path.Path;
      const root = yield* rootOf(host, directory);

      return makeHost(host, resolveIn(host, paths, root));
    }),
  );

export const layerMemory: Layer.Layer<FileSystemEnv | typeof memoryFiles.Identifier> =
  Layer.effectContext(
    makeMemory.pipe(
      Effect.map(({ fs, open }) =>
        Context.make(FileSystemEnv, fs).pipe(Context.add(memoryFiles, open)),
      ),
    ),
  );

export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.use((fileSystem) => fileSystem.stat(path)).pipe(
    Effect.as(true),
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
  );

export const read = (path: string): Stream.Stream<Uint8Array, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.useSync((fileSystem) => fileSystem.read(path)).pipe(Stream.unwrap);

export const readFile = (path: string): Effect.Effect<Uint8Array, FileSystemError, FileSystemEnv> =>
  read(path).pipe(Stream.mkUint8Array);
