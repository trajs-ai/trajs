import { Data } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { SocketError } from "effect/socket/Socket";

import type {
  File,
  SocketFileSystem,
  SocketFileSystemSession,
} from "#/socketfs/SocketFileSystem.ts";

type Method =
  | "connect"
  | keyof SocketFileSystem
  | keyof SocketFileSystemSession
  | `File.${keyof File}`;

export class SocketFileSystemConnectionError extends Data.TaggedError(
  "SocketFileSystemConnectionError",
)<{
  readonly method: Method;
  readonly outcome: "NotSent" | "Unknown";
  readonly cause: SocketError | RpcClientError;
}> {}

export class SocketFileSystemProtocolError extends Data.TaggedError(
  "SocketFileSystemProtocolError",
)<{
  readonly method: Method;
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class SocketFileSystemPlatformError extends Data.TaggedError(
  "SocketFileSystemPlatformError",
)<{
  readonly reason: SocketFileSystemConnectionError | SocketFileSystemProtocolError;
}> {}

export type SocketFileSystemError = PlatformError | SocketFileSystemPlatformError;
