import { isWorkspaceError } from "@cloudflare/computer";
import { FileSystemError } from "@trajs/env/FileSystemError";
import { Match } from "effect";

export const errorOf =
  (path: string) =>
  (cause: unknown): FileSystemError => {
    if (!isWorkspaceError(cause)) return FileSystemError.failed(path, cause);

    const file = cause.path ?? path;

    return Match.value(cause.code).pipe(
      Match.when("ENOENT", () => FileSystemError.notFound(file)),
      Match.when("EEXIST", () => FileSystemError.alreadyExists(file)),
      Match.when("ENOTDIR", () => FileSystemError.typeMismatch(file, "directory")),
      Match.when("EISDIR", () => FileSystemError.typeMismatch(file, "file")),
      Match.when("ENOTEMPTY", () => FileSystemError.directoryNotEmpty(file)),
      Match.whenOr("EACCES", "EPERM", "EROFS", () => FileSystemError.permissionDenied(file)),
      Match.whenOr("EINVAL", "ELOOP", () => FileSystemError.invalidPath(file)),
      Match.orElse(() => FileSystemError.failed(file, cause)),
    );
  };
