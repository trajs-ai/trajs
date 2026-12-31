import {
  type ByteSize,
  Context,
  type Effect,
  type FileSystem,
  type Layer,
  type Option,
  type PathFilter,
  type Scope,
  type Sink,
  type Stream,
} from "effect";
import type { Socket } from "effect/socket";

import type {
  SocketFileSystemError,
  SocketFileSystemPlatformError,
} from "#/socketfs/SocketFileSystemError.ts";

export interface File {
  readonly stat: Effect.Effect<FileSystem.File.Info, SocketFileSystemError>;

  readonly seek: (
    offset: bigint,
    from: FileSystem.SeekMode,
  ) => Effect.Effect<bigint, SocketFileSystemError>;

  readonly sync: Effect.Effect<void, SocketFileSystemError>;

  readonly read: (
    buffer: Uint8Array,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<number, SocketFileSystemError>;

  readonly readAlloc: (
    size: number,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, SocketFileSystemError>;

  readonly truncate: (length?: number) => Effect.Effect<void, SocketFileSystemError>;

  readonly write: (buffer: Uint8Array) => Effect.Effect<number, SocketFileSystemError>;

  readonly writeAll: (buffer: Uint8Array) => Effect.Effect<void, SocketFileSystemError>;
}

interface TempDirectoryOptions {
  readonly directory?: string | undefined;
  readonly prefix?: string | undefined;
}

interface TempFileOptions extends TempDirectoryOptions {
  readonly suffix?: string | undefined;
}

interface WriteOptions {
  readonly flag?: FileSystem.OpenFlag | undefined;
  readonly mode?: number | undefined;
}

interface FileOpenOptions extends WriteOptions {
  readonly noFollow?: boolean | undefined;
}

interface OpenOptions {}

export interface SocketFileSystemSession {
  readonly access: (
    path: string,
    options?: {
      readonly ok?: boolean | undefined;
      readonly readable?: boolean | undefined;
      readonly writable?: boolean | undefined;
    },
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly copy: (
    fromPath: string,
    toPath: string,
    options?: {
      readonly overwrite?: boolean | undefined;
      readonly preserveTimestamps?: boolean | undefined;
    },
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly copyFile: (
    fromPath: string,
    toPath: string,
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly chmod: (path: string, mode: number) => Effect.Effect<void, SocketFileSystemError>;

  readonly chown: (
    path: string,
    uid: number,
    gid: number,
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly glob: (
    input: PathFilter.Input,
    options?: { readonly root?: string | undefined },
  ) => Effect.Effect<Array<string>, SocketFileSystemError>;

  readonly exists: (path: string) => Effect.Effect<boolean, SocketFileSystemError>;

  readonly link: (fromPath: string, toPath: string) => Effect.Effect<void, SocketFileSystemError>;

  readonly lstat: (path: string) => Effect.Effect<FileSystem.File.Info, SocketFileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly mode?: number | undefined;
    },
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly makeTempDirectory: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, SocketFileSystemError>;

  readonly makeTempDirectoryScoped: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, SocketFileSystemError, Scope.Scope>;

  readonly makeTempFile: (
    options?: TempFileOptions,
  ) => Effect.Effect<string, SocketFileSystemError>;

  readonly makeTempFileScoped: (
    options?: TempFileOptions,
  ) => Effect.Effect<string, SocketFileSystemError, Scope.Scope>;

  readonly open: (
    path: string,
    options?: FileOpenOptions,
  ) => Effect.Effect<File, SocketFileSystemError, Scope.Scope>;

  readonly readDirectory: (
    path: string,
    options?: { readonly recursive?: boolean | undefined },
  ) => Effect.Effect<Array<string>, SocketFileSystemError>;

  readonly readDirectoryEntries: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<FileSystem.DirectoryEntry>, SocketFileSystemError>;

  readonly readFile: (path: string) => Effect.Effect<Uint8Array, SocketFileSystemError>;

  readonly readFileString: (
    path: string,
    encoding?: string,
  ) => Effect.Effect<string, SocketFileSystemError>;

  readonly readLink: (path: string) => Effect.Effect<string, SocketFileSystemError>;

  readonly realPath: (path: string) => Effect.Effect<string, SocketFileSystemError>;

  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly force?: boolean | undefined;
    },
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly rename: (oldPath: string, newPath: string) => Effect.Effect<void, SocketFileSystemError>;

  readonly sink: (
    path: string,
    options?: WriteOptions,
  ) => Sink.Sink<void, Uint8Array, never, SocketFileSystemError>;

  readonly stat: (path: string) => Effect.Effect<FileSystem.File.Info, SocketFileSystemError>;

  readonly stream: (
    path: string,
    options?: {
      readonly bytesToRead?: ByteSize.Input | undefined;
      readonly chunkSize?: number | undefined;
      readonly offset?: ByteSize.Input | undefined;
    },
  ) => Stream.Stream<Uint8Array, SocketFileSystemError>;

  readonly symlink: (
    fromPath: string,
    toPath: string,
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly truncate: (path: string, length?: number) => Effect.Effect<void, SocketFileSystemError>;

  readonly utimes: (
    path: string,
    atime: Date | number,
    mtime: Date | number,
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly watch: (
    path: string,
    options?: FileSystem.WatchOptions,
  ) => Stream.Stream<FileSystem.WatchEvent, SocketFileSystemError>;

  readonly writeFile: (
    path: string,
    data: Uint8Array,
    options?: WriteOptions,
  ) => Effect.Effect<void, SocketFileSystemError>;

  readonly writeFileString: (
    path: string,
    data: string,
    options?: WriteOptions,
  ) => Effect.Effect<void, SocketFileSystemError>;
}

export const SocketFileSystemSession = Context.Service<
  SocketFileSystemSession,
  SocketFileSystemSession
>("@trajs/env/socketfs/SocketFileSystemSession");

export interface SocketFileSystem {
  readonly open: (
    path: string,
    options?: OpenOptions,
  ) => Effect.Effect<SocketFileSystemSession, SocketFileSystemError, Scope.Scope>;
}

export const SocketFileSystem = Context.Service<SocketFileSystem, SocketFileSystem>(
  "@trajs/env/socketfs/SocketFileSystem",
);

export type ClientLayer = (
  socket: Socket.Socket,
) => Layer.Layer<SocketFileSystem, SocketFileSystemPlatformError>;

export type ServerLayer = Layer.Layer<never, never, FileSystem.FileSystem | Socket.Socket>;
