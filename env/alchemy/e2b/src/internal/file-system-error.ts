import { FileSystemError } from "@trajs/env/FileSystemError";
import { Match } from "effect";

export const errorOf =
  (path: string) =>
  (error: { readonly _tag: string }): FileSystemError =>
    Match.value(error._tag).pipe(
      Match.when("NotFound", () => FileSystemError.notFound(path)),
      Match.when("Conflict", () => FileSystemError.alreadyExists(path)),
      Match.when("Forbidden", () => FileSystemError.permissionDenied(path)),
      Match.when("Unauthorized", () => FileSystemError.permissionDenied(path)),
      Match.when("SandboxNotRunning", () => FileSystemError.unavailable(path, error)),
      Match.orElse(() => FileSystemError.failed(path, error)),
    );
