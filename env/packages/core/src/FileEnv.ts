import type { Bytes } from "@trajs/bytes";
import { type ByteSize, Context, type Effect } from "effect";
import type { Scope } from "effect/Scope";

import type { FileMetadata, FileSystemError } from "#/FileSystemEnv.ts";

export interface OpenOptions {
  readonly access?: "read" | "update" | "create" | "replace" | undefined;
}

export interface File extends Bytes.Bytes<FileSystemError> {
  readonly stat: Effect.Effect<FileMetadata, FileSystemError>;

  readonly write: (
    data: Uint8Array,
    options: { readonly position: ByteSize.Input | "end" },
  ) => Effect.Effect<void, FileSystemError>;

  readonly truncate: (length: ByteSize.Input) => Effect.Effect<void, FileSystemError>;
}

export interface FileEnv {
  readonly open: (
    path: string,
    options?: OpenOptions,
  ) => Effect.Effect<File, FileSystemError, Scope>;
}

export const FileEnv = Context.Service<FileEnv, FileEnv>("@trajs/env/FileEnv");

export const open = (
  path: string,
  options?: OpenOptions,
): Effect.Effect<File, FileSystemError, FileEnv | Scope> =>
  FileEnv.use((host) => host.open(path, options));
