import { ObjectStorageEnv } from "@trajs/env";
import { Match, type PlatformError } from "effect";

export const errorOf =
  (key: string) =>
  (error: PlatformError.PlatformError): ObjectStorageEnv.ObjectStorageError =>
    Match.value(error.reason).pipe(
      Match.tag("NotFound", () => ObjectStorageEnv.ObjectStorageError.notFound(key)),
      Match.tag("PermissionDenied", () =>
        ObjectStorageEnv.ObjectStorageError.permissionDenied(key),
      ),
      Match.orElse(() => ObjectStorageEnv.ObjectStorageError.failed(key, error)),
    );
