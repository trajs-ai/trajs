import {
  type ByteSize,
  Context,
  Data,
  type Effect,
  type FileSystem,
  type Layer,
  type Option,
  type PathFilter,
  type Sink,
  type Stream,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { Scope } from "effect/Scope";
import type { SocketError } from "effect/socket/Socket";
import type { Stdio } from "effect/Stdio";

import type { ProcessEnv } from "#/ProcessEnv.ts";
import type { ProcessError } from "#/ProcessError.ts";
import type { Command, ExitStatus } from "#/ProcessTypes.ts";

type Method = "connect" | keyof StdFileSystem | `File.${keyof File}`;

export class StdFileSystemConnectionError extends Data.TaggedError("StdFileSystemConnectionError")<{
  readonly method: Method;
  readonly outcome: "NotSent" | "Unknown";
  readonly cause: ProcessError | ExitStatus | SocketError | RpcClientError;
}> {}

export class StdFileSystemProtocolError extends Data.TaggedError("StdFileSystemProtocolError")<{
  readonly method: Method;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type StdFileSystemError =
  | PlatformError
  | StdFileSystemConnectionError
  | StdFileSystemProtocolError;

export interface File {
  readonly stat: Effect.Effect<FileSystem.File.Info, StdFileSystemError>;

  readonly seek: (
    offset: bigint,
    from: FileSystem.SeekMode,
  ) => Effect.Effect<bigint, StdFileSystemError>;

  readonly sync: Effect.Effect<void, StdFileSystemError>;

  readonly read: (
    buffer: Uint8Array,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<number, StdFileSystemError>;

  readonly readAlloc: (
    size: number,
    options?: FileSystem.File.ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, StdFileSystemError>;

  readonly truncate: (length?: number) => Effect.Effect<void, StdFileSystemError>;

  readonly write: (buffer: Uint8Array) => Effect.Effect<number, StdFileSystemError>;

  readonly writeAll: (buffer: Uint8Array) => Effect.Effect<void, StdFileSystemError>;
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

interface OpenOptions extends WriteOptions {
  readonly noFollow?: boolean | undefined;
}

export interface StdFileSystem {
  readonly access: (
    path: string,
    options?: {
      readonly ok?: boolean | undefined;
      readonly readable?: boolean | undefined;
      readonly writable?: boolean | undefined;
    },
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly copy: (
    fromPath: string,
    toPath: string,
    options?: {
      readonly overwrite?: boolean | undefined;
      readonly preserveTimestamps?: boolean | undefined;
    },
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly copyFile: (fromPath: string, toPath: string) => Effect.Effect<void, StdFileSystemError>;

  readonly chmod: (path: string, mode: number) => Effect.Effect<void, StdFileSystemError>;

  readonly chown: (
    path: string,
    uid: number,
    gid: number,
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly glob: (
    input: PathFilter.Input,
    options?: { readonly root?: string | undefined },
  ) => Effect.Effect<Array<string>, StdFileSystemError>;

  readonly exists: (path: string) => Effect.Effect<boolean, StdFileSystemError>;

  readonly link: (fromPath: string, toPath: string) => Effect.Effect<void, StdFileSystemError>;

  readonly lstat: (path: string) => Effect.Effect<FileSystem.File.Info, StdFileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly mode?: number | undefined;
    },
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly makeTempDirectory: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, StdFileSystemError>;

  readonly makeTempDirectoryScoped: (
    options?: TempDirectoryOptions,
  ) => Effect.Effect<string, StdFileSystemError, Scope>;

  readonly makeTempFile: (options?: TempFileOptions) => Effect.Effect<string, StdFileSystemError>;

  readonly makeTempFileScoped: (
    options?: TempFileOptions,
  ) => Effect.Effect<string, StdFileSystemError, Scope>;

  readonly open: (
    path: string,
    options?: OpenOptions,
  ) => Effect.Effect<File, StdFileSystemError, Scope>;

  readonly readDirectory: (
    path: string,
    options?: { readonly recursive?: boolean | undefined },
  ) => Effect.Effect<Array<string>, StdFileSystemError>;

  readonly readDirectoryEntries: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<FileSystem.DirectoryEntry>, StdFileSystemError>;

  readonly readFile: (path: string) => Effect.Effect<Uint8Array, StdFileSystemError>;

  readonly readFileString: (
    path: string,
    encoding?: string,
  ) => Effect.Effect<string, StdFileSystemError>;

  readonly readLink: (path: string) => Effect.Effect<string, StdFileSystemError>;

  readonly realPath: (path: string) => Effect.Effect<string, StdFileSystemError>;

  readonly remove: (
    path: string,
    options?: {
      readonly recursive?: boolean | undefined;
      readonly force?: boolean | undefined;
    },
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly rename: (oldPath: string, newPath: string) => Effect.Effect<void, StdFileSystemError>;

  readonly sink: (
    path: string,
    options?: WriteOptions,
  ) => Sink.Sink<void, Uint8Array, never, StdFileSystemError>;

  readonly stat: (path: string) => Effect.Effect<FileSystem.File.Info, StdFileSystemError>;

  readonly stream: (
    path: string,
    options?: {
      readonly bytesToRead?: ByteSize.Input | undefined;
      readonly chunkSize?: number | undefined;
      readonly offset?: ByteSize.Input | undefined;
    },
  ) => Stream.Stream<Uint8Array, StdFileSystemError>;

  readonly symlink: (fromPath: string, toPath: string) => Effect.Effect<void, StdFileSystemError>;

  readonly truncate: (path: string, length?: number) => Effect.Effect<void, StdFileSystemError>;

  readonly utimes: (
    path: string,
    atime: Date | number,
    mtime: Date | number,
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly watch: (
    path: string,
    options?: FileSystem.WatchOptions,
  ) => Stream.Stream<FileSystem.WatchEvent, StdFileSystemError>;

  readonly writeFile: (
    path: string,
    data: Uint8Array,
    options?: WriteOptions,
  ) => Effect.Effect<void, StdFileSystemError>;

  readonly writeFileString: (
    path: string,
    data: string,
    options?: WriteOptions,
  ) => Effect.Effect<void, StdFileSystemError>;
}

export const StdFileSystem = Context.Service<StdFileSystem, StdFileSystem>(
  "@trajs/env/stdfs/StdFileSystem",
);

export type ClientLayer = (
  command: Command,
) => Layer.Layer<
  StdFileSystem,
  StdFileSystemConnectionError | StdFileSystemProtocolError,
  ProcessEnv
>;

export type ServerLayer = Layer.Layer<never, never, FileSystem.FileSystem | Stdio>;
