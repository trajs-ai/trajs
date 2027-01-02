import { PlatformError } from "effect";
import { RpcClientDefect, type RpcClientError } from "effect/rpc/RpcClientError";

import { mapRpcError, mapRpcStreamError } from "#/internal/remoteError.ts";
import { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";

export const platformError = ({ reason }: PlatformError.PlatformError) => {
  const { module, method, description, cause } = reason;

  if (reason instanceof PlatformError.BadArgument) {
    return RemoteChildProcessSpawnerError.badArgument(module, method, description, cause);
  }

  return RemoteChildProcessSpawnerError.systemError(reason._tag, module, method, {
    description,
    cause,
    syscall: reason.syscall,
    pathOrDescriptor: reason.pathOrDescriptor,
  });
};

const rpcError = (method: string) => (error: RemoteChildProcessSpawnerError | RpcClientError) => {
  if (error instanceof RemoteChildProcessSpawnerError) return error;

  const { reason } = error;

  return reason instanceof RpcClientDefect
    ? RemoteChildProcessSpawnerError.protocolError(method, "Unknown", reason.message, reason.cause)
    : RemoteChildProcessSpawnerError.unavailable(method, "Unknown", error);
};

export const processRpc = (method: string) => mapRpcError(rpcError(method));

export const processOutput = mapRpcStreamError(rpcError("read"));
