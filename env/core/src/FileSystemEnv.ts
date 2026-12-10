import {
  ByteSize,
  Bytes,
  Context,
  Data,
  Effect,
  FileSystem as EffectFileSystem,
  Formatter,
  Layer,
  Match,
  Option,
  type PlatformError,
  Sink,
  Stream,
} from "effect";
import type { Scope } from "effect/Scope";

// A path names a file or a directory, and the abstraction has no other kinds, so
// a link or a device states a file.
export type EntryType = "file" | "directory";

export interface Entry {
  readonly name: string;
  readonly type: EntryType;
}

// A directory holds no bytes of its own, so it states a size of 0.
export interface Info {
  readonly type: EntryType;
  readonly size: number;
  readonly modifiedAt: Date;
}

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

  // The handle closes with the scope that opened it, and without an access it
  // only reads. Opening needs an existing path, since a write sink creates one.
  readonly open: (
    path: string,
    options?: {
      readonly access?: Access | undefined;
    },
  ) => Effect.Effect<File, FileSystemError, Scope>;

  readonly read: (path: string) => Stream.Stream<Uint8Array, FileSystemError>;

  // A write replaces whatever the path held.
  readonly write: (path: string) => Sink.Sink<void, Uint8Array, never, FileSystemError>;
}

export const FileSystem = Context.Service<FileSystem, FileSystem>()("@trajs/env/FileSystem");

export class FileSystemNotFound extends Data.TaggedError("FileSystemNotFound")<{
  readonly path: string;
}> {
  override get message(): string {
    return `No such file or directory: '${this.path}'`;
  }
}

export class FileSystemAlreadyExists extends Data.TaggedError("FileSystemAlreadyExists")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Already exists: '${this.path}'`;
  }
}

// The path names the other kind of entry than the operation needs.
export class FileSystemTypeMismatch extends Data.TaggedError("FileSystemTypeMismatch")<{
  readonly path: string;
  readonly expected: EntryType;
}> {
  override get message(): string {
    return `Not a ${this.expected}: '${this.path}'`;
  }
}

export class FileSystemDirectoryNotEmpty extends Data.TaggedError("FileSystemDirectoryNotEmpty")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Directory is not empty: '${this.path}'`;
  }
}

export class FileSystemPermissionDenied extends Data.TaggedError("FileSystemPermissionDenied")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Permission denied: '${this.path}'`;
  }
}

export class FileSystemInvalidPath extends Data.TaggedError("FileSystemInvalidPath")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Invalid path: '${this.path}'`;
  }
}

// The file system failed for a reason the abstraction does not name.
export class FileSystemFailed extends Data.TaggedError("FileSystemFailed")<{
  readonly path: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `File system failed on '${this.path}': ${Formatter.format(this.cause)}`;
  }
}

export type FileSystemErrorReason =
  | FileSystemNotFound
  | FileSystemAlreadyExists
  | FileSystemTypeMismatch
  | FileSystemDirectoryNotEmpty
  | FileSystemPermissionDenied
  | FileSystemInvalidPath
  | FileSystemFailed;

export class FileSystemError extends Data.TaggedError("FileSystemError")<{
  readonly reason: FileSystemErrorReason;
}> {
  static readonly notFound = (path: string) =>
    new FileSystemError({ reason: new FileSystemNotFound({ path }) });

  static readonly alreadyExists = (path: string) =>
    new FileSystemError({ reason: new FileSystemAlreadyExists({ path }) });

  static readonly typeMismatch = (path: string, expected: EntryType) =>
    new FileSystemError({
      reason: new FileSystemTypeMismatch({ path, expected }),
    });

  static readonly directoryNotEmpty = (path: string) =>
    new FileSystemError({ reason: new FileSystemDirectoryNotEmpty({ path }) });

  static readonly permissionDenied = (path: string) =>
    new FileSystemError({ reason: new FileSystemPermissionDenied({ path }) });

  static readonly invalidPath = (path: string) =>
    new FileSystemError({ reason: new FileSystemInvalidPath({ path }) });

  static readonly failed = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemFailed({ path, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

const errorOf =
  (path: string) =>
  (error: PlatformError.PlatformError): FileSystemError =>
    Match.value(error.reason).pipe(
      Match.tag("NotFound", () => FileSystemError.notFound(path)),
      Match.tag("AlreadyExists", () => FileSystemError.alreadyExists(path)),
      Match.tag("DirectoryNotEmpty", () => FileSystemError.directoryNotEmpty(path)),
      Match.tag("PermissionDenied", () => FileSystemError.permissionDenied(path)),
      Match.orElse(() => FileSystemError.failed(path, error)),
    );

const entryTypeOf = (type: EffectFileSystem.File.Type): EntryType =>
  type === "Directory" ? "directory" : "file";

// A handle keeps the bytes it finds, since emptying a file is `truncate`. POSIX
// has no flag for writing without truncating, so a writable handle opens the
// file read-write.
const flagOf = (access: Access | undefined): EffectFileSystem.OpenFlag =>
  access === undefined || access === "read" ? "r" : "r+";

// A handle states the path that opened it, so its failures name that path.
const handleOf =
  (path: string) =>
  (file: EffectFileSystem.File): File => ({
    seek: (offset, from) =>
      file.seek(BigInt(offset), from).pipe(Effect.asVoid, Effect.mapError(errorOf(path))),
    read: (size) => file.readAlloc(size).pipe(Effect.mapError(errorOf(path))),
    write: (data) => file.writeAll(data).pipe(Effect.mapError(errorOf(path))),
    truncate: (length) => file.truncate(length).pipe(Effect.mapError(errorOf(path))),
  });

// A host provides effect's `FileSystem`, and this layer adapts it to the
// abstraction.
export const layer: Layer.Layer<FileSystem, never, EffectFileSystem.FileSystem> = Layer.effect(
  FileSystem,
  Effect.gen(function* () {
    const host = yield* EffectFileSystem.FileSystem;

    return {
      stat: (path) =>
        host.stat(path).pipe(
          Effect.mapError(errorOf(path)),
          Effect.map((info) => {
            const type = entryTypeOf(info.type);

            return {
              type,
              size: type === "directory" ? 0 : ByteSize.toNumberUnsafe(info.size),
              modifiedAt: Option.getOrThrowWith(
                info.mtime,
                () => new Error(`The platform reports no modification time: '${path}'`),
              ),
            };
          }),
        ),
      readDirectory: (path) =>
        host.readDirectoryEntries(path).pipe(
          Effect.mapError(errorOf(path)),
          Effect.map((entries) =>
            entries.map((entry) => ({ name: entry.name, type: entryTypeOf(entry.type) })),
          ),
        ),
      makeDirectory: (path, options) =>
        host.makeDirectory(path, options).pipe(Effect.mapError(errorOf(path))),
      remove: (path, options) => host.remove(path, options).pipe(Effect.mapError(errorOf(path))),
      // A rename failure can name either path, so it stays unnamed and keeps the
      // platform error.
      rename: (from, to) =>
        host.rename(from, to).pipe(Effect.mapError((error) => FileSystemError.failed(from, error))),
      open: (path, options) =>
        host
          .open(path, { flag: flagOf(options?.access) })
          .pipe(Effect.mapError(errorOf(path)), Effect.map(handleOf(path))),
      read: (path) => host.stream(path).pipe(Stream.mapError(errorOf(path))),
      write: (path) => host.sink(path).pipe(Sink.mapError(errorOf(path))),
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
