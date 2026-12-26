import { FileSystemEnv } from "@trajs/env";
import { Data, Effect, Match, Stream } from "effect";

import { deriveNewContents } from "#/internal/file-update.ts";
import type { Hunk, UpdateFileChunk } from "#/internal/patch.ts";

export class ApplyPatchFailed extends Data.TaggedError("ApplyPatchFailed")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

export interface AffectedPaths {
  readonly added: Array<string>;
  readonly modified: Array<string>;
  readonly deleted: Array<string>;
}

export const summarize = (affected: AffectedPaths): string =>
  [
    "Success. Updated the following files:",
    ...affected.added.map((path) => `A ${path}`),
    ...affected.modified.map((path) => `M ${path}`),
    ...affected.deleted.map((path) => `D ${path}`),
  ].join("\n");

const encoder = new TextEncoder();

const failed = (reason: string) => new ApplyPatchFailed({ reason });

type ApplyEnvironment = FileSystemEnv.FileSystemEnv;

const readText = (path: string): Effect.Effect<string, ApplyPatchFailed, ApplyEnvironment> =>
  FileSystemEnv.read(path).pipe(
    Stream.decodeText(),
    Stream.mkString,
    Effect.mapError((error) => failed(error.message)),
  );

const parentOf = (path: string): string => {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));

  return index <= 0 ? "." : path.slice(0, index);
};

// Parents are created only after a write reports the missing parent, so a
// failed write never creates directories.
const writeText = (
  path: string,
  contents: string,
): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> => {
  const bytes = encoder.encode(contents);
  const write = FileSystemEnv.FileSystemEnv.use((fs) => fs.write(path, bytes));

  return write.pipe(
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () =>
      FileSystemEnv.FileSystemEnv.use((fs) =>
        fs.makeDirectory(parentOf(path), { recursive: true }).pipe(Effect.andThen(write)),
      ),
    ),
    Effect.mapError((error) => failed(`Failed to write file ${path}: ${error.message}`)),
  );
};

const remove = (
  path: string,
  action: string,
): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> =>
  FileSystemEnv.FileSystemEnv.use((fs) => fs.stat(path)).pipe(
    Effect.mapError((error) => failed(`${action} ${path}: ${error.message}`)),
    Effect.flatMap((info): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> =>
      info.type === "directory"
        ? Effect.fail(failed(`${action} ${path}: path is a directory`))
        : FileSystemEnv.FileSystemEnv.use((fs) => fs.remove(path, { recursive: false })).pipe(
            Effect.mapError((error) => failed(`${action} ${path}: ${error.message}`)),
          ),
    ),
  );

const updateFile = (
  path: string,
  movePath: string | undefined,
  chunks: ReadonlyArray<UpdateFileChunk>,
): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> =>
  readText(path).pipe(
    Effect.mapError((error) => failed(`Failed to read file to update ${path}: ${error.message}`)),
    Effect.flatMap((original) =>
      deriveNewContents(original, path, chunks).pipe(
        Effect.fromResult,
        Effect.mapError((error) => failed(error.reason)),
        Effect.flatMap((contents) =>
          movePath === undefined
            ? writeText(path, contents)
            : writeText(movePath, contents).pipe(
                Effect.andThen(remove(path, "Failed to remove original")),
              ),
        ),
      ),
    ),
  );

// Every hunk is checked against the filesystem before anything is written, so a
// bad patch leaves files untouched.
export const verifyHunks = (
  hunks: ReadonlyArray<Hunk>,
): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> => {
  const seen = new Set<string>();

  const verifyHunk = (hunk: Hunk): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> => {
    const path = hunk.path;

    if (seen.has(path)) return Effect.fail(failed(`multiple operations target ${path}`));

    seen.add(path);

    return Match.value(hunk).pipe(
      Match.tag("AddFile", () => Effect.void),
      Match.tag("DeleteFile", () =>
        readText(path).pipe(
          Effect.asVoid,
          Effect.mapError((error) => failed(`Failed to read ${path}: ${error.message}`)),
        ),
      ),
      Match.tag("UpdateFile", ({ chunks }) =>
        readText(path).pipe(
          Effect.mapError((error) =>
            failed(`Failed to read file to update ${path}: ${error.message}`),
          ),
          Effect.flatMap((original) =>
            deriveNewContents(original, path, chunks).pipe(
              Effect.fromResult,
              Effect.mapError((error) => failed(error.reason)),
              Effect.asVoid,
            ),
          ),
        ),
      ),
      Match.exhaustive,
    );
  };

  return Effect.forEach(hunks, verifyHunk, { discard: true });
};

const applyHunk = (
  affected: AffectedPaths,
  hunk: Hunk,
): Effect.Effect<void, ApplyPatchFailed, ApplyEnvironment> =>
  Match.value(hunk).pipe(
    Match.tag("AddFile", ({ path, contents }) =>
      writeText(path, contents).pipe(
        Effect.tap(() => Effect.sync(() => affected.added.push(path))),
      ),
    ),
    Match.tag("DeleteFile", ({ path }) =>
      remove(path, "Failed to delete file").pipe(
        Effect.tap(() => Effect.sync(() => affected.deleted.push(path))),
      ),
    ),
    Match.tag("UpdateFile", ({ path, movePath, chunks }) =>
      updateFile(path, movePath, chunks).pipe(
        Effect.tap(() => Effect.sync(() => affected.modified.push(movePath ?? path))),
      ),
    ),
    Match.exhaustive,
  );

export const applyHunks = (
  hunks: ReadonlyArray<Hunk>,
): Effect.Effect<AffectedPaths, ApplyPatchFailed, ApplyEnvironment> => {
  if (hunks.length === 0) return Effect.fail(failed("No files were modified."));

  const affected: AffectedPaths = { added: [], modified: [], deleted: [] };

  return Effect.forEach(hunks, (hunk) => applyHunk(affected, hunk), {
    discard: true,
  }).pipe(Effect.as(affected));
};
