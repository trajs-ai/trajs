import { Context, type Sink, type Stream } from "effect";

import type { FileSystemError, WriteOptions } from "#/FileSystemEnv.ts";

export interface FileTransferEnv {
  readonly download: (path: string) => Stream.Stream<Uint8Array, FileSystemError>;

  readonly upload: (
    path: string,
    options?: WriteOptions,
  ) => Sink.Sink<void, Uint8Array, never, FileSystemError>;
}

export const FileTransferEnv = Context.Service<FileTransferEnv, FileTransferEnv>(
  "@trajs/env/FileTransferEnv",
);
