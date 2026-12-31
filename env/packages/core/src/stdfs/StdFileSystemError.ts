import { Data } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { SocketError } from "effect/socket/Socket";

import type { ProcessError } from "#/ProcessError.ts";
import type { ExitStatus } from "#/ProcessTypes.ts";
import type { File, StdFileSystem } from "#/stdfs/StdFileSystem.ts";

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

export class StdFileSystemPlatformError extends Data.TaggedError("StdFileSystemPlatformError")<{
  readonly reason: StdFileSystemConnectionError | StdFileSystemProtocolError;
}> {}

export type StdFileSystemError = PlatformError | StdFileSystemPlatformError;
