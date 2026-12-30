import { Match } from "effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { Socket } from "effect/socket";

import { ProcessError } from "#/ProcessError.ts";

export const errorOf =
  (program: string) =>
  (error: ProcessError | RpcClientError | Socket.SocketError): ProcessError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", "SocketError", (failure) =>
        ProcessError.unavailable(program, failure),
      ),
      Match.orElse((error) => error),
    );
