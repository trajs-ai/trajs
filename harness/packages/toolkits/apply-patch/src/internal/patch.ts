import { Data, Result } from "effect";

export const beginPatchMarker = "*** Begin Patch";
export const endPatchMarker = "*** End Patch";
export const addFileMarker = "*** Add File: ";
export const deleteFileMarker = "*** Delete File: ";
export const updateFileMarker = "*** Update File: ";
export const moveToMarker = "*** Move to: ";
export const eofMarker = "*** End of File";
export const changeContextMarker = "@@ ";
export const emptyChangeContextMarker = "@@";
export const environmentIdMarker = "*** Environment ID:";

export class InvalidPatch extends Data.TaggedError("InvalidPatch")<{
  readonly reason: string;
}> {
  get message(): string {
    return `invalid patch: ${this.reason}`;
  }
}

export class InvalidHunk extends Data.TaggedError("InvalidHunk")<{
  readonly reason: string;
  readonly lineNumber: number;
}> {
  get message(): string {
    return `invalid hunk at line ${this.lineNumber}, ${this.reason}`;
  }
}

export type ParseError = InvalidPatch | InvalidHunk;

export interface UpdateFileChunk {
  readonly changeContext: string | undefined;
  readonly oldLines: Array<string>;
  readonly newLines: Array<string>;
  readonly contextLineIndices: Array<readonly [number, number]>;
  readonly isEndOfFile: boolean;
}

export type Hunk = Data.TaggedEnum<{
  AddFile: { readonly path: string; readonly contents: string };
  DeleteFile: { readonly path: string };
  UpdateFile: {
    readonly path: string;
    readonly movePath: string | undefined;
    readonly chunks: ReadonlyArray<UpdateFileChunk>;
  };
}>;

export const { AddFile, DeleteFile, UpdateFile } = Data.taggedEnum<Hunk>();

export interface ApplyPatchArgs {
  readonly hunks: Array<Hunk>;
  readonly patch: string;
  readonly environmentId: string | undefined;
}

const invalidPatch = (reason: string) => new InvalidPatch({ reason });

const invalidHunk = (lineNumber: number, reason: string) => new InvalidHunk({ lineNumber, reason });

type ParserMode =
  | "NotStarted"
  | "StartedPatch"
  | "AddFile"
  | "DeleteFile"
  | "UpdateFile"
  | "EndedPatch";

interface MutableUpdateFileChunk {
  changeContext: string | undefined;
  oldLines: Array<string>;
  newLines: Array<string>;
  contextLineIndices: Array<readonly [number, number]>;
  isEndOfFile: boolean;
}

type MutableHunk =
  | { readonly kind: "AddFile"; readonly path: string; contents: string }
  | { readonly kind: "DeleteFile"; readonly path: string }
  | {
      readonly kind: "UpdateFile";
      readonly path: string;
      movePath: string | undefined;
      readonly chunks: Array<MutableUpdateFileChunk>;
    };

const contextOf = (line: string): MutableUpdateFileChunk => ({
  changeContext: line,
  oldLines: [],
  newLines: [],
  contextLineIndices: [],
  isEndOfFile: false,
});

const emptyChunk = (): MutableUpdateFileChunk => ({
  changeContext: undefined,
  oldLines: [],
  newLines: [],
  contextLineIndices: [],
  isEndOfFile: false,
});

const pushContextLine = (chunk: MutableUpdateFileChunk, line: string): void => {
  chunk.contextLineIndices.push([chunk.oldLines.length, chunk.newLines.length]);
  chunk.oldLines.push(line);
  chunk.newLines.push(line);
};

const chunkIsEmpty = (chunk: MutableUpdateFileChunk): boolean =>
  chunk.oldLines.length === 0 && chunk.newLines.length === 0;

const isContextHeader = (line: string): boolean =>
  line === emptyChangeContextMarker || line.startsWith(changeContextMarker);

const unexpectedUpdateLine = (line: string): string =>
  `Unexpected line found in update hunk: '${line}'. Every line should start with ' ' (context line), '+' (added line), or '-' (removed line)`;

const toChunk = (chunk: MutableUpdateFileChunk): UpdateFileChunk => ({
  changeContext: chunk.changeContext,
  oldLines: [...chunk.oldLines],
  newLines: [...chunk.newLines],
  contextLineIndices: [...chunk.contextLineIndices],
  isEndOfFile: chunk.isEndOfFile,
});

const snapshot = (hunks: ReadonlyArray<MutableHunk>): Array<Hunk> =>
  hunks.map((hunk) => {
    switch (hunk.kind) {
      case "AddFile":
        return AddFile({ path: hunk.path, contents: hunk.contents });

      case "DeleteFile":
        return DeleteFile({ path: hunk.path });

      case "UpdateFile":
        return UpdateFile({
          path: hunk.path,
          movePath: hunk.movePath,
          chunks: hunk.chunks.map(toChunk),
        });
    }
  });

/**
 * Incremental parser for the apply-patch format, line by line. It follows the
 * `apply_patch.lark` grammar while tolerating surrounding whitespace around
 * markers.
 */
export class StreamingPatchParser {
  private lineBuffer = "";
  private mode: ParserMode = "NotStarted";
  private updateHunkLineNumber = 0;
  private readonly hunks: Array<MutableHunk> = [];
  private environment: string | undefined;
  private lineNumber = 0;

  pushDelta(delta: string): Array<Hunk> {
    for (const char of delta) {
      if (char !== "\n") {
        this.lineBuffer += char;
        continue;
      }

      const line = this.lineBuffer.endsWith("\r") ? this.lineBuffer.slice(0, -1) : this.lineBuffer;

      this.lineBuffer = "";
      this.lineNumber += 1;
      this.processLine(line);
    }

    return snapshot(this.hunks);
  }

  finish(): Array<Hunk> {
    if (this.lineBuffer.length > 0) {
      const line = this.lineBuffer;

      this.lineBuffer = "";
      this.lineNumber += 1;

      if (line.trim() === endPatchMarker) {
        this.ensureUpdateHunkIsNotEmpty(line.trim());
        this.mode = "EndedPatch";
      } else {
        this.processLine(line);
      }
    }

    if (this.mode !== "EndedPatch")
      throw invalidPatch("The last line of the patch must be '*** End Patch'");

    return snapshot(this.hunks);
  }

  get environmentId(): string | undefined {
    return this.environment;
  }

  private ensureUpdateHunkIsNotEmpty(line: string): void {
    const last = this.hunks.at(-1);

    if (last?.kind !== "UpdateFile") return;

    if (this.mode === "UpdateFile" && last.chunks.length === 0)
      throw invalidHunk(
        this.updateHunkLineNumber,
        `Update file hunk for path '${last.path}' is empty`,
      );

    const chunk = last.chunks.at(-1);

    if (chunk === undefined || !chunkIsEmpty(chunk)) return;

    if (line === endPatchMarker)
      throw invalidHunk(this.lineNumber, "Update hunk does not contain any lines");

    throw invalidHunk(
      this.lineNumber,
      `Unexpected line found in update hunk: '${line}'. Every line should start with ' ' (context line), '+' (added line), or '-' (removed line)`,
    );
  }

  private handleHunkHeadersAndEndPatch(trimmed: string): boolean {
    if (this.mode === "StartedPatch" && trimmed.startsWith(environmentIdMarker)) {
      if (this.environment !== undefined)
        throw invalidPatch("apply_patch environment_id cannot be specified more than once");

      const environment = trimmed.slice(environmentIdMarker.length).trim();

      if (environment.length === 0)
        throw invalidPatch("apply_patch environment_id cannot be empty");

      this.environment = environment;

      return true;
    }

    if (trimmed === endPatchMarker) {
      this.ensureUpdateHunkIsNotEmpty(trimmed);
      this.mode = "EndedPatch";

      return true;
    }

    if (trimmed.startsWith(addFileMarker)) {
      this.ensureUpdateHunkIsNotEmpty(trimmed);
      this.hunks.push({
        kind: "AddFile",
        path: trimmed.slice(addFileMarker.length),
        contents: "",
      });
      this.mode = "AddFile";

      return true;
    }

    if (trimmed.startsWith(deleteFileMarker)) {
      this.ensureUpdateHunkIsNotEmpty(trimmed);
      this.hunks.push({
        kind: "DeleteFile",
        path: trimmed.slice(deleteFileMarker.length),
      });
      this.mode = "DeleteFile";

      return true;
    }

    if (trimmed.startsWith(updateFileMarker)) {
      this.ensureUpdateHunkIsNotEmpty(trimmed);
      this.hunks.push({
        kind: "UpdateFile",
        path: trimmed.slice(updateFileMarker.length),
        movePath: undefined,
        chunks: [],
      });
      this.mode = "UpdateFile";
      this.updateHunkLineNumber = this.lineNumber;

      return true;
    }

    return false;
  }

  private processLine(line: string): void {
    const trimmed = line.trim();

    switch (this.mode) {
      case "NotStarted": {
        if (trimmed === beginPatchMarker) {
          this.mode = "StartedPatch";

          return;
        }

        throw invalidPatch("The first line of the patch must be '*** Begin Patch'");
      }

      case "StartedPatch": {
        if (this.handleHunkHeadersAndEndPatch(trimmed)) return;

        throw invalidHunk(
          this.lineNumber,
          `'${trimmed}' is not a valid hunk header. Valid hunk headers: '*** Add File: {path}', '*** Delete File: {path}', '*** Update File: {path}'`,
        );
      }

      case "AddFile": {
        if (this.handleHunkHeadersAndEndPatch(trimmed)) return;

        const last = this.hunks.at(-1);

        if (line.startsWith("+") && last?.kind === "AddFile") {
          last.contents = `${last.contents}${line.slice(1)}\n`;

          return;
        }

        throw invalidHunk(
          this.lineNumber,
          `'${trimmed}' is not a valid hunk header. Valid hunk headers: '*** Add File: {path}', '*** Delete File: {path}', '*** Update File: {path}'`,
        );
      }

      case "DeleteFile": {
        if (this.handleHunkHeadersAndEndPatch(trimmed)) return;

        throw invalidHunk(
          this.lineNumber,
          `'${trimmed}' is not a valid hunk header. Valid hunk headers: '*** Add File: {path}', '*** Delete File: {path}', '*** Update File: {path}'`,
        );
      }

      case "UpdateFile": {
        this.processUpdateFileLine(line, trimmed);

        return;
      }

      case "EndedPatch": {
        if (trimmed.length > 0)
          throw invalidPatch("The last line of the patch must be '*** End Patch'");
      }
    }
  }

  private processUpdateFileLine(line: string, _trimmed: string): void {
    const updateLine = line.trimEnd();

    if (this.handleHunkHeadersAndEndPatch(updateLine)) return;

    const last = this.hunks.at(-1);

    if (last?.kind !== "UpdateFile") {
      throw invalidHunk(this.lineNumber, unexpectedUpdateLine(line));
    }

    const tail = last.chunks.at(-1);

    if (tail?.isEndOfFile === true) {
      if (updateLine.length === 0) return;

      if (!isContextHeader(updateLine))
        throw invalidHunk(
          this.lineNumber,
          `Expected update hunk to start with a @@ context marker, got: '${line}'`,
        );
    }

    if (
      last.chunks.length === 0 &&
      last.movePath === undefined &&
      updateLine.startsWith(moveToMarker)
    ) {
      last.movePath = updateLine.slice(moveToMarker.length);

      return;
    }

    if (isContextHeader(updateLine) && tail !== undefined && chunkIsEmpty(tail))
      throw invalidHunk(this.lineNumber, unexpectedUpdateLine(line));

    const ensureChunk = (): MutableUpdateFileChunk => {
      const chunk = tail ?? emptyChunk();

      if (tail === undefined) last.chunks.push(chunk);

      return chunk;
    };

    if (updateLine === emptyChangeContextMarker) {
      last.chunks.push(emptyChunk());

      return;
    }

    if (updateLine.startsWith(changeContextMarker)) {
      const changeContext = updateLine.slice(changeContextMarker.length);

      last.chunks.push(contextOf(changeContext));

      return;
    }

    if (updateLine === eofMarker) {
      if (tail === undefined || chunkIsEmpty(tail))
        throw invalidHunk(this.lineNumber, "Update hunk does not contain any lines");

      tail.isEndOfFile = true;

      return;
    }

    if (line.length === 0) {
      pushContextLine(ensureChunk(), "");

      return;
    }

    if (line.startsWith(" ")) {
      pushContextLine(ensureChunk(), line.slice(1));

      return;
    }

    if (line.startsWith("+")) {
      ensureChunk().newLines.push(line.slice(1));

      return;
    }

    if (line.startsWith("-")) {
      ensureChunk().oldLines.push(line.slice(1));

      return;
    }

    if (tail !== undefined && !chunkIsEmpty(tail))
      throw invalidHunk(
        this.lineNumber,
        `Expected update hunk to start with a @@ context marker, got: '${line}'`,
      );

    throw invalidHunk(this.lineNumber, unexpectedUpdateLine(line));
  }
}

const splitLines = (patch: string): Array<string> =>
  patch
    .trim()
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));

const heredocOpeners = ["<<EOF", "<<'EOF'", '<<"EOF"'];

const checkBoundariesStrict = (lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  const first = lines.at(0)?.trim();
  const last = lines.at(-1)?.trim();

  if (first === beginPatchMarker && last === endPatchMarker) return lines;

  if (first !== beginPatchMarker)
    throw invalidPatch("The first line of the patch must be '*** Begin Patch'");

  throw invalidPatch("The last line of the patch must be '*** End Patch'");
};

const checkBoundariesLenient = (lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  try {
    return checkBoundariesStrict(lines);
  } catch (error) {
    const first = lines.at(0);
    const last = lines.at(-1);

    if (
      first !== undefined &&
      last !== undefined &&
      heredocOpeners.includes(first) &&
      last.endsWith("EOF") &&
      lines.length >= 4
    )
      return checkBoundariesStrict(lines.slice(1, -1));

    throw error;
  }
};

export const parsePatch = (patch: string): Result.Result<ApplyPatchArgs, ParseError> => {
  try {
    const lines = checkBoundariesLenient(splitLines(patch));
    const text = lines.join("\n");
    const parser = new StreamingPatchParser();

    parser.pushDelta(text);

    return Result.succeed({
      hunks: parser.finish(),
      patch: text,
      environmentId: parser.environmentId,
    });
  } catch (cause) {
    // SAFETY: the parser throws only the `InvalidPatch` and `InvalidHunk`
    // errors declared by `ParseError`.
    return Result.fail(cause as ParseError);
  }
};
