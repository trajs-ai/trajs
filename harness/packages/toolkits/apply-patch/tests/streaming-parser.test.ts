import { describe, expect, test } from "vite-plus/test";

import { AddFile, DeleteFile, UpdateFile, StreamingPatchParser } from "#/internal/patch.ts";

const emptyChunk = (
  overrides: Partial<Parameters<typeof UpdateFile>[0]["chunks"][number]> = {},
) => ({
  changeContext: undefined,
  oldLines: [],
  newLines: [],
  contextLineIndices: [],
  isEndOfFile: false,
  ...overrides,
});

describe("StreamingPatchParser", () => {
  test("streams complete lines before end patch", () => {
    let parser = new StreamingPatchParser();

    expect(parser.pushDelta("*** Begin Patch\n*** Add File: src/hello.txt\n+hello\n+wor")).toEqual([
      AddFile({ path: "src/hello.txt", contents: "hello\n" }),
    ]);
    expect(parser.pushDelta("ld\n")).toEqual([
      AddFile({ path: "src/hello.txt", contents: "hello\nworld\n" }),
    ]);

    parser = new StreamingPatchParser();
    expect(
      parser.pushDelta(
        "*** Begin Patch\n*** Update File: src/old.rs\n*** Move to: src/new.rs\n@@\n-old\n+new\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "src/old.rs",
        movePath: "src/new.rs",
        chunks: [emptyChunk({ oldLines: ["old"], newLines: ["new"] })],
      }),
    ]);

    parser = new StreamingPatchParser();
    expect(parser.pushDelta("*** Begin Patch\n*** Delete File: gone.txt")).toEqual([]);
    expect(parser.pushDelta("\n")).toEqual([DeleteFile({ path: "gone.txt" })]);

    parser = new StreamingPatchParser();
    expect(
      parser.pushDelta(
        "*** Begin Patch\n*** Add File: src/one.txt\n+one\n*** Delete File: src/two.txt\n",
      ),
    ).toEqual([
      AddFile({ path: "src/one.txt", contents: "one\n" }),
      DeleteFile({ path: "src/two.txt" }),
    ]);
  });

  test("exposes the environment id", () => {
    const patch =
      "*** Begin Patch\n*** Environment ID: remote\n*** Add File: src/hello.txt\n+hello\n*** End Patch\n";

    const parser = new StreamingPatchParser();

    expect(parser.pushDelta(patch)).toEqual([
      AddFile({ path: "src/hello.txt", contents: "hello\n" }),
    ]);
    expect(parser.environmentId).toBe("remote");

    const duplicate = new StreamingPatchParser();
    expect(() =>
      duplicate.pushDelta(
        "*** Begin Patch\n*** Environment ID: first\n*** Environment ID: second\n",
      ),
    ).toThrow("apply_patch environment_id cannot be specified more than once");

    const empty = new StreamingPatchParser();
    expect(() => empty.pushDelta("*** Begin Patch\n*** Environment ID:   \n")).toThrow(
      "apply_patch environment_id cannot be empty",
    );
  });

  test("streams a large patch split by character", () => {
    const patch = `*** Begin Patch
*** Add File: docs/release-notes.md
+# Release notes
+
+## CLI
+- Surface apply_patch progress while arguments stream.
+- Keep final patch application gated on the completed tool call.
+- Include file summaries in the progress event payload.
*** Update File: src/config.rs
@@ impl Config
-    pub apply_patch_progress: bool,
+    pub stream_apply_patch_progress: bool,
     pub include_diagnostics: bool,
@@ fn default_progress_interval()
-    Duration::from_millis(500)
+    Duration::from_millis(250)
*** Delete File: src/legacy_patch_progress.rs
*** Update File: crates/cli/src/main.rs
*** Move to: crates/cli/src/bin/codex.rs
@@ fn run()
-    let args = Args::parse();
-    dispatch(args)
+    let cli = Cli::parse();
+    dispatch(cli)
*** Add File: tests/fixtures/apply_patch_progress.json
+{
+  "type": "apply_patch_progress",
+  "hunks": [
+    { "operation": "add", "path": "docs/release-notes.md" },
+    { "operation": "update", "path": "src/config.rs" }
+  ]
+}
*** Update File: README.md
@@ Development workflow
 Build the Rust workspace before opening a pull request.
+When touching streamed tool calls, include parser coverage for partial input.
+Prefer tests that exercise the exact event payload shape.
*** Delete File: docs/old-apply-patch-progress.md
*** End Patch`;

    const parser = new StreamingPatchParser();
    let maxHunkCount = 0;
    const sawHunkCounts: Array<number> = [];
    let hunks: ReturnType<StreamingPatchParser["pushDelta"]> = [];

    for (const char of patch) {
      const updated = parser.pushDelta(char);

      if (updated.length > 0) {
        expect(updated.length).toBeGreaterThanOrEqual(maxHunkCount);

        if (updated.length > maxHunkCount) {
          sawHunkCounts.push(updated.length);
          maxHunkCount = updated.length;
        }

        hunks = updated;
      }
    }

    expect(sawHunkCounts).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(hunks).toHaveLength(7);
    expect(
      hunks.map((hunk) => {
        switch (hunk._tag) {
          case "AddFile":
            return "add";
          case "DeleteFile":
            return "delete";
          case "UpdateFile":
            return hunk.movePath === undefined ? "update" : "move-update";
        }
      }),
    ).toEqual(["add", "update", "delete", "move-update", "add", "update", "delete"]);
  });

  test("keeps indented update markers as context lines", () => {
    const parser = new StreamingPatchParser();

    expect(
      parser.pushDelta(
        "*** Begin Patch\n*** Update File: a.txt\n@@\n-old a\n+new a\n *** Update File: b.txt\n@@\n-old b\n+new b\n*** End Patch\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "a.txt",
        movePath: undefined,
        chunks: [
          emptyChunk({
            oldLines: ["old a", "*** Update File: b.txt"],
            newLines: ["new a", "*** Update File: b.txt"],
            contextLineIndices: [[1, 1]],
          }),
          emptyChunk({ oldLines: ["old b"], newLines: ["new b"] }),
        ],
      }),
    ]);
  });

  test("preserves bare empty update lines", () => {
    const parser = new StreamingPatchParser();

    expect(
      parser.pushDelta(
        "*** Begin Patch\n*** Update File: file.txt\n@@\n context before\n\n context after\n*** End Patch\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "file.txt",
        movePath: undefined,
        chunks: [
          emptyChunk({
            oldLines: ["context before", "", "context after"],
            newLines: ["context before", "", "context after"],
            contextLineIndices: [
              [0, 0],
              [1, 1],
              [2, 2],
            ],
          }),
        ],
      }),
    ]);
  });

  test("ignores empty lines after end of file", () => {
    const parser = new StreamingPatchParser();

    expect(
      parser.pushDelta(
        "*** Begin Patch\n*** Update File: file.txt\n@@\n+quux\n*** End of File\n\n*** End Patch\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "file.txt",
        movePath: undefined,
        chunks: [emptyChunk({ newLines: ["quux"], isEndOfFile: true })],
      }),
    ]);
  });

  test("matches line ending behavior", () => {
    let parser = new StreamingPatchParser();

    expect(
      parser.pushDelta(
        "*** Begin Patch\r\n*** Update File: file.txt\r\n@@\r\n-old\r\n+new\r\n*** End Patch\r\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "file.txt",
        movePath: undefined,
        chunks: [emptyChunk({ oldLines: ["old"], newLines: ["new"] })],
      }),
    ]);

    parser = new StreamingPatchParser();
    expect(
      parser.pushDelta(
        "*** Begin Patch\r\n*** Update File: file.txt\r\n@@\r\n-old\r\r\n+new\r\n*** End Patch\r\n",
      ),
    ).toEqual([
      UpdateFile({
        path: "file.txt",
        movePath: undefined,
        chunks: [emptyChunk({ oldLines: ["old\r"], newLines: ["new"] })],
      }),
    ]);
  });

  test("finish processes the final line without newline", () => {
    let parser = new StreamingPatchParser();
    const added = [AddFile({ path: "file.txt", contents: "hello\n" })];

    expect(
      parser.pushDelta("*** Begin Patch\n*** Add File: file.txt\n+hello\n*** End Patch"),
    ).toEqual(added);
    expect(parser.finish()).toEqual(added);

    parser = new StreamingPatchParser();

    const updated = [
      UpdateFile({
        path: "file.txt",
        movePath: undefined,
        chunks: [emptyChunk({ oldLines: ["old"], newLines: ["new"] })],
      }),
    ];

    expect(
      parser.pushDelta("*** Begin Patch\n*** Update File: file.txt\n@@\n-old\n+new\n*** End Patch"),
    ).toEqual(updated);
    expect(parser.finish()).toEqual(updated);
  });

  test("finish requires end patch", () => {
    const parser = new StreamingPatchParser();

    expect(parser.pushDelta("*** Begin Patch\n*** Add File: file.txt\n+hello\n")).toEqual([
      AddFile({ path: "file.txt", contents: "hello\n" }),
    ]);
    expect(() => parser.finish()).toThrow("The last line of the patch must be '*** End Patch'");
  });

  test("rejects content after end patch", () => {
    let parser = new StreamingPatchParser();

    expect(() =>
      parser.pushDelta("*** Begin Patch\n*** Add File: file.txt\n+hello\n*** End Patch\nextra\n"),
    ).toThrow("The last line of the patch must be '*** End Patch'");

    parser = new StreamingPatchParser();
    expect(
      parser.pushDelta("*** Begin Patch\n*** Add File: file.txt\n+hello\n*** End Patch\n \t\n"),
    ).toEqual([AddFile({ path: "file.txt", contents: "hello\n" })]);
  });

  test("returns errors", () => {
    const invalidHunkHeader = (line: number) =>
      `invalid hunk at line ${line}, 'bad' is not a valid hunk header. Valid hunk headers: '*** Add File: {path}', '*** Delete File: {path}', '*** Update File: {path}'`;

    const parserWith = (delta: string) => {
      const parser = new StreamingPatchParser();

      return () => parser.pushDelta(delta);
    };

    expect(parserWith("bad\n")).toThrow("The first line of the patch must be '*** Begin Patch'");

    expect(() => {
      const parser = new StreamingPatchParser();

      parser.pushDelta("*** Begin Patch\n");
      parser.pushDelta("bad\n");
    }).toThrow(invalidHunkHeader(2));
    expect(parserWith("*** Begin Patch\n*** Add File: file.txt\nbad\n")).toThrow(
      invalidHunkHeader(3),
    );
    expect(parserWith("*** Begin Patch\n*** Delete File: file.txt\nbad\n")).toThrow(
      invalidHunkHeader(3),
    );
    expect(parserWith("*** Begin Patch\n*** Update File: file.txt\n*** End Patch\n")).toThrow(
      "Update file hunk for path 'file.txt' is empty",
    );
    expect(
      parserWith(
        "*** Begin Patch\n*** Update File: old.txt\n*** Move to: new.txt\n*** Delete File: other.txt\n",
      ),
    ).toThrow("Update file hunk for path 'old.txt' is empty");
    expect(parserWith("*** Begin Patch\n*** Update File: file.txt\n@@\n*** End Patch\n")).toThrow(
      "Update hunk does not contain any lines",
    );
    expect(parserWith("*** Begin Patch\n*** Update File: file.txt\n@@\n*** End of File\n")).toThrow(
      "Update hunk does not contain any lines",
    );
    expect(parserWith("*** Begin Patch\n*** Update File: file.txt\n@@\n@@\n")).toThrow(
      "Unexpected line found in update hunk: '@@'. Every line should start with ' ' (context line), '+' (added line), or '-' (removed line)",
    );
    expect(parserWith("*** Begin Patch\n*** Update File: file.txt\n@@\n-old\nbad\n")).toThrow(
      "Expected update hunk to start with a @@ context marker, got: 'bad'",
    );
    expect(
      parserWith("*** Begin Patch\n*** Update File: file.txt\n@@\n*** Update File: other.txt\n"),
    ).toThrow(
      "Unexpected line found in update hunk: '*** Update File: other.txt'. Every line should start with ' ' (context line), '+' (added line), or '-' (removed line)",
    );
  });
});
