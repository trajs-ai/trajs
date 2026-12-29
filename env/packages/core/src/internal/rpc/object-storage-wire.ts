import { Match } from "effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { ObjectStorageError } from "#/ObjectStorageEnv.ts";

export const errorOf =
  (key: string) =>
  (error: ObjectStorageError | RpcClientError): ObjectStorageError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => ObjectStorageError.failed(key, failure)),
      Match.orElse((error) => error),
    );
