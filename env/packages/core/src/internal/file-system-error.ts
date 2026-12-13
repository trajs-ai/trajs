import { Match, type PlatformError } from "effect";

import { FileSystemError } from "#/FileSystemError.ts";

export const errorOf =
  (path: string) =>
  (error: PlatformError.PlatformError): FileSystemError =>
    Match.value(error.reason).pipe(
      Match.tag("NotFound", () => FileSystemError.notFound(path)),
      Match.tag("AlreadyExists", () => FileSystemError.alreadyExists(path)),
      Match.tag("DirectoryNotEmpty", () => FileSystemError.directoryNotEmpty(path)),
      Match.tag("PermissionDenied", () => FileSystemError.permissionDenied(path)),
      Match.orElse(() => FileSystemError.failed(path, error)),
    );
