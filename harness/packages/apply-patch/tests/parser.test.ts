import { Result } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { AddFile, DeleteFile, UpdateFile, parsePatch } from "#/internal/patch.ts";

describe("parsePatch", () => {
  test("rejects bad boundaries", () => {
    const badFirst = parsePatch("bad");
    const badLast = parsePatch("*** Begin Patch\nbad");

    expect(Result.isFailure(badFirst) && badFirst.failure.message).toBe(
      "invalid patch: The first line of the patch must be '*** Begin Patch'",
    );
    expect(Result.isFailure(badLast) && badLast.failure.message).toBe(
      "invalid patch: The last line of the patch must be '*** End Patch'",
    );
  });

  test("parses an add file hunk", () => {
    const result = parsePatch("*** Begin Patch \n*** Add File: foo\n+hi\n *** End Patch");

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([
      AddFile({ path: "foo", contents: "hi\n" }),
    ]);
  });

  test("rejects an empty update hunk", () => {
    const result = parsePatch("*** Begin Patch\n*** Update File: test.py\n*** End Patch");

    expect(Result.isFailure(result) && result.failure.message).toBe(
      "invalid hunk at line 2, Update file hunk for path 'test.py' is empty",
    );
  });

  test("accepts an empty patch", () => {
    const result = parsePatch("*** Begin Patch\n*** End Patch");

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([]);
  });

  test("parses multiple hunks", () => {
    const result = parsePatch(
      [
        "*** Begin Patch",
        "*** Add File: path/add.py",
        "+abc",
        "+def",
        "*** Delete File: path/delete.py",
        "*** Update File: path/update.py",
        "*** Move to: path/update2.py",
        "@@ def f():",
        "-    pass",
        "+    return 123",
        "*** End Patch",
      ].join("\n"),
    );

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([
      AddFile({ path: "path/add.py", contents: "abc\ndef\n" }),
      DeleteFile({ path: "path/delete.py" }),
      UpdateFile({
        path: "path/update.py",
        movePath: "path/update2.py",
        chunks: [
          {
            changeContext: "def f():",
            oldLines: ["    pass"],
            newLines: ["    return 123"],
            contextLineIndices: [],
            isEndOfFile: false,
          },
        ],
      }),
    ]);
  });

  test("parses an update hunk followed by an add hunk", () => {
    const result = parsePatch(
      [
        "*** Begin Patch",
        "*** Update File: file.py",
        "@@",
        "+line",
        "*** Add File: other.py",
        "+content",
        "*** End Patch",
      ].join("\n"),
    );

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([
      UpdateFile({
        path: "file.py",
        movePath: undefined,
        chunks: [
          {
            changeContext: undefined,
            oldLines: [],
            newLines: ["line"],
            contextLineIndices: [],
            isEndOfFile: false,
          },
        ],
      }),
      AddFile({ path: "other.py", contents: "content\n" }),
    ]);
  });

  test("parses an update hunk without an explicit @@ header", () => {
    const result = parsePatch(
      ["*** Begin Patch", "*** Update File: file2.py", " import foo", "+bar", "*** End Patch"].join(
        "\n",
      ),
    );

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([
      UpdateFile({
        path: "file2.py",
        movePath: undefined,
        chunks: [
          {
            changeContext: undefined,
            oldLines: ["import foo"],
            newLines: ["import foo", "bar"],
            contextLineIndices: [[0, 0]],
            isEndOfFile: false,
          },
        ],
      }),
    ]);
  });

  test("preserves the end of file marker", () => {
    const patch =
      "*** Begin Patch\n*** Update File: file.txt\n@@\n+quux\n*** End of File\n\n*** End Patch";

    const result = parsePatch(patch);

    expect(Result.isSuccess(result) && result.success).toEqual({
      hunks: [
        UpdateFile({
          path: "file.txt",
          movePath: undefined,
          chunks: [
            {
              changeContext: undefined,
              oldLines: [],
              newLines: ["quux"],
              contextLineIndices: [],
              isEndOfFile: true,
            },
          ],
        }),
      ],
      patch,
      environmentId: undefined,
    });
  });

  test("accepts relative and absolute hunk paths", () => {
    const result = parsePatch(
      [
        "*** Begin Patch",
        "*** Add File: relative-add.py",
        "+content",
        "*** Delete File: /absolute-delete.py",
        "*** Update File: /absolute-update.py",
        "@@",
        "-old",
        "+new",
        "*** End Patch",
      ].join("\n"),
    );

    expect(Result.isSuccess(result) && result.success.hunks).toEqual([
      AddFile({ path: "relative-add.py", contents: "content\n" }),
      DeleteFile({ path: "/absolute-delete.py" }),
      UpdateFile({
        path: "/absolute-update.py",
        movePath: undefined,
        chunks: [
          {
            changeContext: undefined,
            oldLines: ["old"],
            newLines: ["new"],
            contextLineIndices: [],
            isEndOfFile: false,
          },
        ],
      }),
    ]);
  });

  test("accepts heredoc wrappers", () => {
    const patchText = [
      "*** Begin Patch",
      "*** Update File: file2.py",
      " import foo",
      "+bar",
      "*** End Patch",
    ].join("\n");

    const expectedHunks = [
      UpdateFile({
        path: "file2.py",
        movePath: undefined,
        chunks: [
          {
            changeContext: undefined,
            oldLines: ["import foo"],
            newLines: ["import foo", "bar"],
            contextLineIndices: [[0, 0]],
            isEndOfFile: false,
          },
        ],
      }),
    ];

    for (const opener of ["<<EOF", "<<'EOF'", '<<"EOF"']) {
      const result = parsePatch(`${opener}\n${patchText}\nEOF\n`);

      expect(Result.isSuccess(result)).toBe(true);
      expect(Result.isSuccess(result) && result.success.hunks).toEqual(expectedHunks);
    }

    const mismatched = parsePatch(`<<"EOF'\n${patchText}\nEOF\n`);

    expect(Result.isFailure(mismatched) && mismatched.failure.message).toBe(
      "invalid patch: The first line of the patch must be '*** Begin Patch'",
    );

    const unclosed = parsePatch("<<EOF\n*** Begin Patch\n*** Update File: file2.py\nEOF\n");

    expect(Result.isFailure(unclosed) && unclosed.failure.message).toBe(
      "invalid patch: The last line of the patch must be '*** End Patch'",
    );
  });

  test("parses the environment id preamble", () => {
    const result = parsePatch(
      [
        "*** Begin Patch",
        "*** Environment ID: remote",
        "*** Add File: hello.txt",
        "+hello",
        "*** End Patch",
      ].join("\n"),
    );

    expect(Result.isSuccess(result) && result.success).toEqual({
      hunks: [AddFile({ path: "hello.txt", contents: "hello\n" })],
      patch: [
        "*** Begin Patch",
        "*** Environment ID: remote",
        "*** Add File: hello.txt",
        "+hello",
        "*** End Patch",
      ].join("\n"),
      environmentId: "remote",
    });

    const empty = parsePatch(
      [
        "*** Begin Patch",
        "*** Environment ID:   ",
        "*** Add File: hello.txt",
        "+hello",
        "*** End Patch",
      ].join("\n"),
    );

    expect(Result.isFailure(empty) && empty.failure.message).toBe(
      "invalid patch: apply_patch environment_id cannot be empty",
    );
  });
});
