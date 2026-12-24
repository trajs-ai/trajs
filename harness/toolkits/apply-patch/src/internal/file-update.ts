import { Data, Result } from "effect";

import type { UpdateFileChunk } from "#/internal/patch.ts";
import { seekSequence } from "#/internal/seek-sequence.ts";
import { type Replacement, SourceFile } from "#/internal/text-file.ts";

export class ComputeReplacements extends Data.TaggedError("ComputeReplacements")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

const computeReplacements = (
  originalLines: ReadonlyArray<string>,
  path: string,
  chunks: ReadonlyArray<UpdateFileChunk>,
): Result.Result<Array<Replacement>, ComputeReplacements> =>
  Result.gen(function* () {
    const replacements: Array<Replacement> = [];
    let lineIndex = 0;

    for (const chunk of chunks) {
      if (chunk.changeContext !== undefined) {
        const contextIndex = yield* Result.fromNullishOr(
          seekSequence(originalLines, [chunk.changeContext], lineIndex, false),
          () =>
            new ComputeReplacements({
              reason: `Failed to find context '${chunk.changeContext}' in ${path}`,
            }),
        );

        lineIndex = contextIndex + 1;
      }

      if (chunk.oldLines.length === 0) {
        replacements.push([originalLines.length, 0, chunk.newLines]);

        continue;
      }

      // The last element of `oldLines` is often an empty string standing in for
      // the terminating newline. `SourceFile` keeps terminators on the
      // preceding line, so retry without it when the direct search fails.
      let pattern = chunk.oldLines;
      let newSlice = chunk.newLines;
      let found = seekSequence(originalLines, pattern, lineIndex, chunk.isEndOfFile);

      if (found === undefined && pattern.at(-1) === "") {
        pattern = pattern.slice(0, -1);
        newSlice = newSlice.at(-1) === "" ? newSlice.slice(0, -1) : newSlice;
        found = seekSequence(originalLines, pattern, lineIndex, chunk.isEndOfFile);
      }

      const start = yield* Result.fromNullishOr(
        found,
        () =>
          new ComputeReplacements({
            reason: `Failed to find expected lines in ${path}:\n${chunk.oldLines.join("\n")}`,
          }),
      );

      // Context lines occur on both sides of a chunk. Leave those original
      // lines in place so their exact contents and terminators survive,
      // especially in files with mixed line endings.
      let oldStart = 0;
      let newStart = 0;

      for (const [oldContext, newContext] of chunk.contextLineIndices) {
        if (oldContext >= pattern.length || newContext >= newSlice.length) break;

        if (oldStart !== oldContext || newStart !== newContext)
          replacements.push([
            start + oldStart,
            oldContext - oldStart,
            newSlice.slice(newStart, newContext),
          ]);

        oldStart = oldContext + 1;
        newStart = newContext + 1;
      }

      if (oldStart !== pattern.length || newStart !== newSlice.length)
        replacements.push([start + oldStart, pattern.length - oldStart, newSlice.slice(newStart)]);

      lineIndex = start + pattern.length;
    }

    return replacements.sort((left, right) => left[0] - right[0]);
  });

export const deriveNewContents = (
  originalContents: string,
  path: string,
  chunks: ReadonlyArray<UpdateFileChunk>,
): Result.Result<string, ComputeReplacements> => {
  const sourceFile = SourceFile.parse(originalContents);

  return computeReplacements(sourceFile.lineTexts(), path, chunks).pipe(
    Result.map((replacements) => {
      sourceFile.applyReplacements(replacements);

      return sourceFile.intoContents();
    }),
  );
};
