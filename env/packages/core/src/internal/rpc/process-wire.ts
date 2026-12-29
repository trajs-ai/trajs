import { Match, Schema } from "effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { ProcessError } from "#/ProcessError.ts";

export const Id = Schema.Struct({ id: Schema.String });

export const errorOf =
  (program: string) =>
  (error: ProcessError | RpcClientError): ProcessError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => ProcessError.unavailable(program, failure)),
      Match.orElse((error) => error),
    );
