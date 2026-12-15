import { ObjectStorageEnv } from "@trajs/env";
import { Match } from "effect";

export const errorOf =
  (key: string) =>
  (error: { readonly _tag: string }): ObjectStorageEnv.ObjectStorageError =>
    Match.value(error._tag).pipe(
      Match.when("NoSuchKey", () => ObjectStorageEnv.ObjectStorageError.notFound(key)),
      Match.when("NotFound", () => ObjectStorageEnv.ObjectStorageError.notFound(key)),
      Match.when("AccessDenied", () => ObjectStorageEnv.ObjectStorageError.permissionDenied(key)),
      Match.orElse(() => ObjectStorageEnv.ObjectStorageError.failed(key, error)),
    );
