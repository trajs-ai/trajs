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

import { RpcFileSystemError } from "#/rpc/RpcFileSystemError.ts";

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
  readonly close: Effect.Effect<void, RpcFileSystemError>;
}

export interface File {
  readonly close: Effect.Effect<void, RpcFileSystemError>;

  readonly stat: Effect.Effect<FileInfo, RpcFileSystemError>;

  readonly sync: Effect.Effect<void, RpcFileSystemError>;

  readonly seek: (offset: bigint, from: SeekMode) => Effect.Effect<bigint, RpcFileSystemError>;

  readonly read: (
    size: number,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, RpcFileSystemError>;

  readonly write: (data: Uint8Array) => Effect.Effect<number, RpcFileSystemError>;

  readonly writeAll: (data: Uint8Array) => Effect.Effect<void, RpcFileSystemError>;

  readonly truncate: (length: number) => Effect.Effect<void, RpcFileSystemError>;
}

export interface RpcFileSystem {
  readonly access: (
    path: string,
    options?: {
      readonly readable?: boolean | undefined;
      readonly writable?: boolean | undefined;
    },
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly exists: (path: string) => Effect.Effect<boolean, RpcFileSystemError>;

  readonly stat: (path: string) => Effect.Effect<FileInfo, RpcFileSystemError>;

  readonly lstat: (path: string) => Effect.Effect<FileInfo, RpcFileSystemError>;

  readonly realPath: (path: string) => Effect.Effect<string, RpcFileSystemError>;

  readonly readLink: (path: string) => Effect.Effect<string, RpcFileSystemError>;

  readonly open: (
    path: string,
    options?: OpenOptions,
  ) => Effect.Effect<File, RpcFileSystemError, Scope.Scope>;

  readonly readFile: (
    path: string,
    options?: ReadFileOptions,
  ) => Stream.Stream<Uint8Array, RpcFileSystemError>;

  readonly readFileString: (
    path: string,
    encoding?: string,
  ) => Effect.Effect<string, RpcFileSystemError>;

  readonly writeFile: (
    path: string,
    data: Uint8Array,
    options?: OpenOptions,
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly writeFileString: (
    path: string,
    data: string,
    options?: OpenOptions,
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly sink: (
    path: string,
    options?: OpenOptions,
  ) => Sink.Sink<void, Uint8Array, never, RpcFileSystemError>;

  readonly truncate: (path: string, length: number) => Effect.Effect<void, RpcFileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly mode?: number | undefined;
    },
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly readDirectory: (
    path: string,
    options?: { readonly recursive?: boolean | undefined },
  ) => Stream.Stream<DirectoryEntry, RpcFileSystemError>;

  readonly glob: (
    patterns: string | ReadonlyArray<string>,
    options?: { readonly root?: string | undefined },
  ) => Stream.Stream<string, RpcFileSystemError>;

  readonly makeTempDirectory: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, RpcFileSystemError>;

  readonly makeTempDirectoryScoped: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<ScopedPath, RpcFileSystemError, Scope.Scope>;

  readonly makeTempFile: (options?: TempFileOptions) => Effect.Effect<string, RpcFileSystemError>;

  readonly makeTempFileScoped: (
    options?: TempFileOptions,
  ) => Effect.Effect<ScopedPath, RpcFileSystemError, Scope.Scope>;

  readonly copy: (
    fromPath: string,
    toPath: string,
    options?: {
      readonly overwrite?: boolean | undefined;
      readonly preserveTimestamps?: boolean | undefined;
    },
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly copyFile: (fromPath: string, toPath: string) => Effect.Effect<void, RpcFileSystemError>;

  readonly rename: (fromPath: string, toPath: string) => Effect.Effect<void, RpcFileSystemError>;

  readonly link: (fromPath: string, toPath: string) => Effect.Effect<void, RpcFileSystemError>;

  readonly symlink: (fromPath: string, toPath: string) => Effect.Effect<void, RpcFileSystemError>;

  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly force?: boolean | undefined;
    },
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly chmod: (path: string, mode: number) => Effect.Effect<void, RpcFileSystemError>;

  readonly chown: (
    path: string,
    uid: number,
    gid: number,
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly utimes: (
    path: string,
    atime: Date | number,
    mtime: Date | number,
  ) => Effect.Effect<void, RpcFileSystemError>;

  readonly watch: (
    path: string,
    options?: WatchOptions,
  ) => Stream.Stream<WatchEvent, RpcFileSystemError>;
}

export const RpcFileSystem = Context.Service<RpcFileSystem, RpcFileSystem>(
  "@trajs/env/rpc/RpcFileSystem",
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
}).annotate({ identifier: "RpcFileSystem.DirectoryEntry" }) satisfies Schema.Codec<DirectoryEntry>;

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
}).annotate({ identifier: "RpcFileSystem.FileInfo" }) satisfies Schema.Codec<FileInfo>;

const WatchEvent = Schema.TaggedUnion({
  Ready: {},
  Create: { path: Schema.String },
  Update: { path: Schema.String },
  Remove: { path: Schema.String },
  Overflow: {},
}).annotate({ identifier: "RpcFileSystem.WatchEvent" }) satisfies Schema.Codec<WatchEvent>;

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
    error: RpcFileSystemError,
  }),
  Rpc.make("copy", {
    payload: {
      ...Paths.fields,
      overwrite: Schema.optional(Schema.Boolean),
      preserveTimestamps: Schema.optional(Schema.Boolean),
    },
    error: RpcFileSystemError,
  }),
  Rpc.make("copyFile", { payload: Paths, error: RpcFileSystemError }),
  Rpc.make("chmod", {
    payload: { ...Path.fields, mode: Schema.Natural },
    error: RpcFileSystemError,
  }),
  Rpc.make("chown", {
    payload: { ...Path.fields, uid: Schema.Int, gid: Schema.Int },
    error: RpcFileSystemError,
  }),
  Rpc.make("glob", {
    payload: {
      patterns: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
      root: Schema.optional(Schema.String),
    },
    success: Schema.String,
    error: RpcFileSystemError,
    stream: true,
  }),
  Rpc.make("link", { payload: Paths, error: RpcFileSystemError }),
  Rpc.make("lstat", { payload: Path, success: FileInfo, error: RpcFileSystemError }),
  Rpc.make("makeDirectory", {
    payload: {
      ...Path.fields,
      recursive: Schema.optional(Schema.Boolean),
      mode: Schema.optional(Schema.Natural),
    },
    error: RpcFileSystemError,
  }),
  Rpc.make("makeTempDirectory", {
    payload: TempDirectory,
    success: Schema.String,
    error: RpcFileSystemError,
  }),
  Rpc.make("makeTempFile", {
    payload: TempFile,
    success: Schema.String,
    error: RpcFileSystemError,
  }),
  Rpc.make("readDirectory", {
    payload: { ...Path.fields, recursive: Schema.optional(Schema.Boolean) },
    success: DirectoryEntry,
    error: RpcFileSystemError,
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
    error: RpcFileSystemError,
    stream: true,
  }),
  Rpc.make("readLink", { payload: Path, success: Schema.String, error: RpcFileSystemError }),
  Rpc.make("realPath", { payload: Path, success: Schema.String, error: RpcFileSystemError }),
  Rpc.make("remove", {
    payload: {
      ...Path.fields,
      recursive: Schema.optional(Schema.Boolean),
      force: Schema.optional(Schema.Boolean),
    },
    error: RpcFileSystemError,
  }),
  Rpc.make("rename", { payload: Paths, error: RpcFileSystemError }),
  Rpc.make("stat", { payload: Path, success: FileInfo, error: RpcFileSystemError }),
  Rpc.make("symlink", { payload: Paths, error: RpcFileSystemError }),
  Rpc.make("truncate", {
    payload: { ...Path.fields, ...Truncate.fields },
    error: RpcFileSystemError,
  }),
  Rpc.make("utimes", {
    payload: { ...Path.fields, atime: Time, mtime: Time },
    error: RpcFileSystemError,
  }),
  Rpc.make("watch", {
    payload: Watch,
    success: WatchEvent,
    error: RpcFileSystemError,
    stream: true,
  }),
  Rpc.make("writeFile", { payload: WriteFile, error: RpcFileSystemError }),
);

const TempPath = Schema.Struct({ ...Id.fields, ...Path.fields });

const handles = RpcGroup.make(
  Rpc.make("makeTempDirectoryScoped", {
    payload: TempDirectory,
    success: TempPath,
    error: RpcFileSystemError,
  }),
  Rpc.make("makeTempFileScoped", {
    payload: TempFile,
    success: TempPath,
    error: RpcFileSystemError,
  }),
  Rpc.make("open", { payload: Open, success: Id, error: RpcFileSystemError }),
  Rpc.make("close", { payload: Id, error: RpcFileSystemError }),
  Rpc.make("file.stat", { payload: Id, success: FileInfo, error: RpcFileSystemError }),
  Rpc.make("file.seek", {
    payload: { ...Id.fields, ...Seek.fields },
    success: Position,
    error: RpcFileSystemError,
  }),
  Rpc.make("file.sync", { payload: Id, error: RpcFileSystemError }),
  Rpc.make("file.read", {
    payload: { ...Id.fields, ...Read.fields },
    success: Schema.Option(Bytes),
    error: RpcFileSystemError,
  }),
  Rpc.make("file.truncate", {
    payload: { ...Id.fields, ...Truncate.fields },
    error: RpcFileSystemError,
  }),
  Rpc.make("file.write", {
    payload: { ...Id.fields, data: Bytes },
    success: Schema.Natural.check(Schema.isLessThanOrEqualTo(MaxChunkSize)),
    error: RpcFileSystemError,
  }),
);

export const fileSystemRpc = paths.merge(handles);

export type Client = RpcClient.FromGroup<typeof fileSystemRpc, RpcClientError>;

export const Client = Context.Service<Client, Client>("@trajs/env/rpc/RpcFileSystem/Client");

const notImplemented = Effect.die(new Error("RpcFileSystem is not implemented"));

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof fileSystemRpc>>;

export const handlerLayer: Layer.Layer<Handlers, never, FileSystem.FileSystem> =
  Layer.effectContext(notImplemented);

export const serverLayer: Layer.Layer<never, never, FileSystem.FileSystem | RpcServer.Protocol> =
  Layer.effectDiscard(notImplemented);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  notImplemented,
);

export const layer: Layer.Layer<RpcFileSystem, never, Client> = Layer.effect(
  RpcFileSystem,
  notImplemented,
);
