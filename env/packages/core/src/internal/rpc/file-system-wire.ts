import { Match } from "effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { FileSystemError } from "#/FileSystemError.ts";

export const errorOf =
  (path: string) =>
  (error: FileSystemError | RpcClientError): FileSystemError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => FileSystemError.unavailable(path, failure)),
      Match.orElse((error) => error),
    );
