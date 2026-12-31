import {
  type ByteSize,
  Context,
  Effect,
  type FileSystem,
  Layer,
  type Option,
  Schema,
  type Scope,
  type Sink,
  type Stream,
} from "effect";
import { Rpc, type RpcClient, RpcGroup, type RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { RemoteFileSystemError } from "#/remote/RemoteFileSystemError.ts";

export type FileType = FileSystem.File.Type;

export type FileInfo = FileSystem.File.Info;

export type DirectoryEntry = FileSystem.DirectoryEntry;

export type OpenFlag = FileSystem.OpenFlag;

export type SeekMode = FileSystem.SeekMode;

export type WatchEvent =
  | Readonly<{ _tag: "Ready" }>
  | FileSystem.WatchEvent
  | Readonly<{ _tag: "Overflow" }>;

export interface WatchOptions {
  readonly recursive?: boolean | undefined;
}

interface TempDirectoryOptions {
  readonly directory?: string | undefined;
  readonly prefix?: string | undefined;
}

interface TempFileOptions extends TempDirectoryOptions {
  readonly suffix?: string | undefined;
}

interface OpenOptions {
  readonly flag?: OpenFlag | undefined;
  readonly mode?: number | undefined;
  readonly noFollow?: boolean | undefined;
}

interface ReadFileOptions {
  readonly offset?: ByteSize.Input | undefined;
  readonly bytesToRead?: ByteSize.Input | undefined;
  readonly chunkSize?: number | undefined;
}

interface ScopedPath {
  readonly path: string;
  readonly close: Effect.Effect<void, RemoteFileSystemError>;
}

export interface File {
  readonly close: Effect.Effect<void, RemoteFileSystemError>;

  readonly stat: Effect.Effect<FileInfo, RemoteFileSystemError>;

  readonly sync: Effect.Effect<void, RemoteFileSystemError>;

  readonly seek: (offset: bigint, from: SeekMode) => Effect.Effect<bigint, RemoteFileSystemError>;

  readonly read: (
    size: number,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, RemoteFileSystemError>;

  readonly write: (data: Uint8Array) => Effect.Effect<number, RemoteFileSystemError>;

  readonly writeAll: (data: Uint8Array) => Effect.Effect<void, RemoteFileSystemError>;

  readonly truncate: (length: number) => Effect.Effect<void, RemoteFileSystemError>;
}

export interface RemoteFileSystem {
  readonly access: (
    path: string,
    options?: {
      readonly readable?: boolean | undefined;
      readonly writable?: boolean | undefined;
    },
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly exists: (path: string) => Effect.Effect<boolean, RemoteFileSystemError>;

  readonly stat: (path: string) => Effect.Effect<FileInfo, RemoteFileSystemError>;

  readonly lstat: (path: string) => Effect.Effect<FileInfo, RemoteFileSystemError>;

  readonly realPath: (path: string) => Effect.Effect<string, RemoteFileSystemError>;

  readonly readLink: (path: string) => Effect.Effect<string, RemoteFileSystemError>;

  readonly open: (
    path: string,
    options?: OpenOptions,
  ) => Effect.Effect<File, RemoteFileSystemError, Scope.Scope>;

  readonly readFile: (
    path: string,
    options?: ReadFileOptions,
  ) => Stream.Stream<Uint8Array, RemoteFileSystemError>;

  readonly readFileString: (
    path: string,
    encoding?: string,
  ) => Effect.Effect<string, RemoteFileSystemError>;

  readonly writeFile: (
    path: string,
    data: Uint8Array,
    options?: OpenOptions,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly writeFileString: (
    path: string,
    data: string,
    options?: OpenOptions,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly sink: (
    path: string,
    options?: OpenOptions,
  ) => Sink.Sink<void, Uint8Array, never, RemoteFileSystemError>;

  readonly truncate: (path: string, length: number) => Effect.Effect<void, RemoteFileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly mode?: number | undefined;
    },
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly readDirectory: (
    path: string,
    options?: { readonly recursive?: boolean | undefined },
  ) => Stream.Stream<DirectoryEntry, RemoteFileSystemError>;

  readonly glob: (
    patterns: string | ReadonlyArray<string>,
    options?: { readonly root?: string | undefined },
  ) => Stream.Stream<string, RemoteFileSystemError>;

  readonly makeTempDirectory: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, RemoteFileSystemError>;

  readonly makeTempDirectoryScoped: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<ScopedPath, RemoteFileSystemError, Scope.Scope>;

  readonly makeTempFile: (
    options?: TempFileOptions,
  ) => Effect.Effect<string, RemoteFileSystemError>;

  readonly makeTempFileScoped: (
    options?: TempFileOptions,
  ) => Effect.Effect<ScopedPath, RemoteFileSystemError, Scope.Scope>;

  readonly copy: (
    fromPath: string,
    toPath: string,
    options?: {
      readonly overwrite?: boolean | undefined;
      readonly preserveTimestamps?: boolean | undefined;
    },
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly copyFile: (
    fromPath: string,
    toPath: string,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly rename: (fromPath: string, toPath: string) => Effect.Effect<void, RemoteFileSystemError>;

  readonly link: (fromPath: string, toPath: string) => Effect.Effect<void, RemoteFileSystemError>;

  readonly symlink: (
    fromPath: string,
    toPath: string,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly force?: boolean | undefined;
    },
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly chmod: (path: string, mode: number) => Effect.Effect<void, RemoteFileSystemError>;

  readonly chown: (
    path: string,
    uid: number,
    gid: number,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly utimes: (
    path: string,
    atime: Date | number,
    mtime: Date | number,
  ) => Effect.Effect<void, RemoteFileSystemError>;

  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, RemoteFileSystemError>;
}

export const RemoteFileSystem = Context.Service<RemoteFileSystem, RemoteFileSystem>(
  "@trajs/env/remote/RemoteFileSystem",
);

const FileType = Schema.Literals([
  "File",
  "Directory",
  "SymbolicLink",
  "BlockDevice",
  "CharacterDevice",
  "FIFO",
  "Socket",
  "Unknown",
]) satisfies Schema.Codec<FileType>;

const OpenFlag = Schema.Literals([
  "r",
  "r+",
  "w",
  "wx",
  "w+",
  "wx+",
  "a",
  "ax",
  "a+",
  "ax+",
]) satisfies Schema.Codec<OpenFlag>;

const SeekMode = Schema.Literals(["start", "current"]) satisfies Schema.Codec<SeekMode>;

const DirectoryEntry = Schema.Struct({
  name: Schema.String,
  type: FileType,
}).annotate({
  identifier: "RemoteFileSystem.DirectoryEntry",
}) satisfies Schema.Codec<DirectoryEntry>;

const FileInfo = Schema.Struct({
  type: FileType,
  mtime: Schema.Option(Schema.Date),
  atime: Schema.Option(Schema.Date),
  birthtime: Schema.Option(Schema.Date),
  dev: Schema.BigInt,
  ino: Schema.Option(Schema.BigInt),
  mode: Schema.Natural,
  nlink: Schema.Option(Schema.BigInt),
  uid: Schema.Option(Schema.Natural),
  gid: Schema.Option(Schema.Natural),
  rdev: Schema.Option(Schema.BigInt),
  size: Schema.ByteSize,
  blksize: Schema.Option(Schema.ByteSize),
  blocks: Schema.Option(Schema.BigInt),
}).annotate({ identifier: "RemoteFileSystem.FileInfo" }) satisfies Schema.Codec<FileInfo>;

const WatchEvent = Schema.TaggedUnion({
  Ready: {},
  Create: { path: Schema.String },
  Update: { path: Schema.String },
  Remove: { path: Schema.String },
  Overflow: {},
}).annotate({ identifier: "RemoteFileSystem.WatchEvent" }) satisfies Schema.Codec<WatchEvent>;

const MaxChunkSize = 1024 * 1024;

const ChunkSize = Schema.Natural.check(
  Schema.isGreaterThan(0),
  Schema.isLessThanOrEqualTo(MaxChunkSize),
);

const Bytes = Schema.Uint8Array.check(Schema.isMaxLength(MaxChunkSize));

const Position = Schema.BigInt.check(Schema.isGreaterThanOrEqualToBigInt(0n));

const Id = Schema.Struct({ id: Schema.String.check(Schema.isUUID(4)) });

const Path = Schema.Struct({ path: Schema.String });

const Paths = Schema.Struct({ fromPath: Schema.String, toPath: Schema.String });

const Time = Schema.Union([Schema.Date, Schema.Finite]);

const TempDirectory = Schema.Struct({
  directory: Schema.optional(Schema.String),
  prefix: Schema.optional(Schema.String),
});

const TempFile = Schema.Struct({
  ...TempDirectory.fields,
  suffix: Schema.optional(Schema.String),
});

const Open = Schema.Struct({
  ...Path.fields,
  flag: Schema.optional(OpenFlag),
  mode: Schema.optional(Schema.Natural),
  noFollow: Schema.optional(Schema.Boolean),
});

const WriteFile = Schema.Struct({
  ...Open.fields,
  data: Bytes,
});

const Read = Schema.Struct({
  size: ChunkSize,
  position: Schema.optional(Position),
});

const Seek = Schema.Struct({ offset: Schema.BigInt, from: SeekMode });

const Truncate = Schema.Struct({ length: Schema.Natural });

const Watch = Schema.Struct({
  ...Path.fields,
  recursive: Schema.optional(Schema.Boolean),
}) satisfies Schema.Codec<WatchOptions & { readonly path: string }>;

const paths = RpcGroup.make(
  Rpc.make("access", {
    payload: {
      ...Path.fields,
      readable: Schema.optional(Schema.Boolean),
      writable: Schema.optional(Schema.Boolean),
    },
    error: RemoteFileSystemError,
  }),
  Rpc.make("copy", {
    payload: {
      ...Paths.fields,
      overwrite: Schema.optional(Schema.Boolean),
      preserveTimestamps: Schema.optional(Schema.Boolean),
    },
    error: RemoteFileSystemError,
  }),
  Rpc.make("copyFile", { payload: Paths, error: RemoteFileSystemError }),
  Rpc.make("chmod", {
    payload: { ...Path.fields, mode: Schema.Natural },
    error: RemoteFileSystemError,
  }),
  Rpc.make("chown", {
    payload: { ...Path.fields, uid: Schema.Int, gid: Schema.Int },
    error: RemoteFileSystemError,
  }),
  Rpc.make("glob", {
    payload: {
      patterns: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
      root: Schema.optional(Schema.String),
    },
    success: Schema.String,
    error: RemoteFileSystemError,
    stream: true,
  }),
  Rpc.make("link", { payload: Paths, error: RemoteFileSystemError }),
  Rpc.make("lstat", { payload: Path, success: FileInfo, error: RemoteFileSystemError }),
  Rpc.make("makeDirectory", {
    payload: {
      ...Path.fields,
      recursive: Schema.optional(Schema.Boolean),
      mode: Schema.optional(Schema.Natural),
    },
    error: RemoteFileSystemError,
  }),
  Rpc.make("makeTempDirectory", {
    payload: TempDirectory,
    success: Schema.String,
    error: RemoteFileSystemError,
  }),
  Rpc.make("makeTempFile", {
    payload: TempFile,
    success: Schema.String,
    error: RemoteFileSystemError,
  }),
  Rpc.make("readDirectory", {
    payload: { ...Path.fields, recursive: Schema.optional(Schema.Boolean) },
    success: DirectoryEntry,
    error: RemoteFileSystemError,
    stream: true,
  }),
  Rpc.make("readFile", {
    payload: {
      ...Path.fields,
      offset: Schema.optional(Position),
      bytesToRead: Schema.optional(Position),
      chunkSize: Schema.optional(ChunkSize),
    },
    success: Bytes,
    error: RemoteFileSystemError,
    stream: true,
  }),
  Rpc.make("readLink", { payload: Path, success: Schema.String, error: RemoteFileSystemError }),
  Rpc.make("realPath", { payload: Path, success: Schema.String, error: RemoteFileSystemError }),
  Rpc.make("remove", {
    payload: {
      ...Path.fields,
      recursive: Schema.optional(Schema.Boolean),
      force: Schema.optional(Schema.Boolean),
    },
    error: RemoteFileSystemError,
  }),
  Rpc.make("rename", { payload: Paths, error: RemoteFileSystemError }),
  Rpc.make("stat", { payload: Path, success: FileInfo, error: RemoteFileSystemError }),
  Rpc.make("symlink", { payload: Paths, error: RemoteFileSystemError }),
  Rpc.make("truncate", {
    payload: { ...Path.fields, ...Truncate.fields },
    error: RemoteFileSystemError,
  }),
  Rpc.make("utimes", {
    payload: { ...Path.fields, atime: Time, mtime: Time },
    error: RemoteFileSystemError,
  }),
  Rpc.make("watch", {
    payload: Watch,
    success: WatchEvent,
    error: RemoteFileSystemError,
    stream: true,
  }),
  Rpc.make("writeFile", { payload: WriteFile, error: RemoteFileSystemError }),
);

const TempPath = Schema.Struct({ ...Id.fields, ...Path.fields });

const handles = RpcGroup.make(
  Rpc.make("makeTempDirectoryScoped", {
    payload: TempDirectory,
    success: TempPath,
    error: RemoteFileSystemError,
  }),
  Rpc.make("makeTempFileScoped", {
    payload: TempFile,
    success: TempPath,
    error: RemoteFileSystemError,
  }),
  Rpc.make("open", { payload: Open, success: Id, error: RemoteFileSystemError }),
  Rpc.make("close", { payload: Id, error: RemoteFileSystemError }),
  Rpc.make("file.stat", { payload: Id, success: FileInfo, error: RemoteFileSystemError }),
  Rpc.make("file.seek", {
    payload: { ...Id.fields, ...Seek.fields },
    success: Position,
    error: RemoteFileSystemError,
  }),
  Rpc.make("file.sync", { payload: Id, error: RemoteFileSystemError }),
  Rpc.make("file.read", {
    payload: { ...Id.fields, ...Read.fields },
    success: Schema.Option(Bytes),
    error: RemoteFileSystemError,
  }),
  Rpc.make("file.truncate", {
    payload: { ...Id.fields, ...Truncate.fields },
    error: RemoteFileSystemError,
  }),
  Rpc.make("file.write", {
    payload: { ...Id.fields, data: Bytes },
    success: Schema.Natural.check(Schema.isLessThanOrEqualTo(MaxChunkSize)),
    error: RemoteFileSystemError,
  }),
);

export const fileSystemRpc = paths.merge(handles);

export type Client = RpcClient.FromGroup<typeof fileSystemRpc, RpcClientError>;

export const Client = Context.Service<Client, Client>("@trajs/env/remote/RemoteFileSystem/Client");

const notImplemented = Effect.die(new Error("RemoteFileSystem is not implemented"));

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof fileSystemRpc>>;

export const handlerLayer: Layer.Layer<Handlers, never, FileSystem.FileSystem> =
  Layer.effectContext(notImplemented);

export const serverLayer: Layer.Layer<never, never, FileSystem.FileSystem | RpcServer.Protocol> =
  Layer.effectDiscard(notImplemented);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  notImplemented,
);

export const layer: Layer.Layer<RemoteFileSystem, never, Client> = Layer.effect(
  RemoteFileSystem,
  notImplemented,
);
