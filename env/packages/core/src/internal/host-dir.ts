import { Effect, FileSystem as EffectFileSystem, Option, type Path } from "effect";

import { FileSystemError } from "#/FileSystemError.ts";
import * as internal from "#/internal/file-system-error.ts";

export type ResolveMode = "existing" | "create" | "entry";

export const rootOf = (
  host: EffectFileSystem.FileSystem,
  directory: string,
): Effect.Effect<string, FileSystemError> =>
  Effect.gen(function* () {
    if (!directory || directory.includes("\0")) {
      return yield* FileSystemError.invalidPath(directory);
    }

    const errorOf = internal.errorOf(directory);
    const root = yield* host.realPath(directory).pipe(Effect.mapError(errorOf));
    const info = yield* host.stat(root).pipe(Effect.mapError(errorOf));

    if (info.type !== "Directory") {
      return yield* FileSystemError.typeMismatch(directory, "directory");
    }

    return root;
  });

export const resolveIn = (host: EffectFileSystem.FileSystem, paths: Path.Path, root: string) =>
  Effect.fnUntraced(function* (path: string, mode: ResolveMode) {
    const file = Option.getOrUndefined(paths.resolveWithin(root, path.replace(/^\/+/, "")));

    if (file === undefined || path.includes("\0")) return yield* FileSystemError.invalidPath(path);

    if (mode === "entry" && paths.relative(root, file) === "") {
      return yield* FileSystemError.invalidPath(path);
    }

    // Rename and remove act on the entry itself, without following its final symlink.
    let existing = mode === "entry" ? paths.dirname(file) : file;

    // Stop at dangling symlinks too, so realPath fails before a write can follow one.
    while (mode === "create" && existing !== root) {
      const found = yield* host.lstat(existing).pipe(
        Effect.as(true),
        Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
        Effect.mapError(internal.errorOf(path)),
      );

      if (found) break;

      existing = paths.dirname(existing);
    }

    const real = yield* host.realPath(existing).pipe(Effect.mapError(internal.errorOf(path)));

    if (real === existing) return file;

    if (Option.isNone(paths.resolveWithin(root, paths.relative(root, real)))) {
      return yield* FileSystemError.permissionDenied(path);
    }

    return paths.join(real, paths.relative(existing, file));
  });
