import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, test } from "vite-plus/test";

import { applyPatch, withTempDir } from "./support.ts";

const assertUpdated = async (
  name: string,
  original: string,
  patch: string,
  expected: string,
): Promise<void> => {
  await withTempDir(async (cwd) => {
    const target = join(cwd, name);

    await writeFile(target, original);

    const outcome = await applyPatch(cwd, patch);

    expect(outcome).toEqual({
      isFailure: false,
      message: `Success. Updated the following files:\nM ${name}`,
    });
    expect(await readFile(target, "utf8")).toBe(expected);
  });
};

describe("apply_patch tool", () => {
  test("applies multiple operations", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "modify.txt"), "line1\nline2\n");
      await writeFile(join(cwd, "delete.txt"), "obsolete\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Add File: nested/new.txt\n+created\n*** Delete File: delete.txt\n*** Update File: modify.txt\n@@\n-line2\n+changed\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message:
          "Success. Updated the following files:\nA nested/new.txt\nM modify.txt\nD delete.txt",
      });
      expect(await readFile(join(cwd, "nested/new.txt"), "utf8")).toBe("created\n");
      expect(await readFile(join(cwd, "modify.txt"), "utf8")).toBe("line1\nchanged\n");
    });
  });

  test("applies multiple chunks", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "multi.txt"), "line1\nline2\nline3\nline4\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: multi.txt\n@@\n-line2\n+changed2\n@@\n-line4\n+changed4\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM multi.txt",
      });
      expect(await readFile(join(cwd, "multi.txt"), "utf8")).toBe(
        "line1\nchanged2\nline3\nchanged4\n",
      );
    });
  });

  test("rejects overlapping end of file chunks", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "overlapping.txt"), "one\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: overlapping.txt\n@@\n-one\n+first\n@@\n-one\n+second\n*** End of File\n*** End Patch",
      );

      expect(outcome.isFailure).toBe(true);
      expect(outcome.message).toBe(
        `apply_patch verification failed: Failed to find expected lines in overlapping.txt:\none`,
      );
      expect(await readFile(join(cwd, "overlapping.txt"), "utf8")).toBe("one\n");
    });
  });

  test("preserves crlf from target file", () =>
    assertUpdated(
      "crlf.txt",
      "one\r\ntwo\r\nthree\r\n",
      "*** Begin Patch\n*** Update File: crlf.txt\n@@\n-one\n+uno\n@@\n two\n+\n+between\n three\n*** End Patch",
      "uno\r\ntwo\r\n\r\nbetween\r\nthree\r\n",
    ));

  test("appends after trailing blank crlf line", () =>
    assertUpdated(
      "trailing_blank.txt",
      "a\r\n\r\n",
      "*** Begin Patch\n*** Update File: trailing_blank.txt\n@@\n+new\n*** End Patch",
      "a\r\n\r\nnew\r\n",
    ));

  test("preserves cr from target file", () =>
    assertUpdated(
      "cr.txt",
      "one\rtwo\rthree\r",
      "*** Begin Patch\n*** Update File: cr.txt\n@@\n-one\n+uno\n@@\n two\n+\n+between\n three\n*** End Patch",
      "uno\rtwo\r\rbetween\rthree\r",
    ));

  test("preserves change order with repeated lines", () =>
    assertUpdated(
      "repeated.txt",
      "a\nb\n",
      "*** Begin Patch\n*** Update File: repeated.txt\n@@\n-a\n-b\n+b\n+b\n+a\n*** End Patch",
      "b\nb\na\n",
    ));

  test("preserves repeated context line ending", () =>
    assertUpdated(
      "repeated_context.txt",
      "same\r\nsame\n",
      "*** Begin Patch\n*** Update File: repeated_context.txt\n@@\n-same\n same\n*** End Patch",
      "same\n",
    ));

  test("preserves untouched mixed line endings", () =>
    assertUpdated(
      "mixed.txt",
      "one\r\ntwo\rthree\nfour\r\n",
      "*** Begin Patch\n*** Update File: mixed.txt\n@@\n one\n two\n-three\n+THREE\n four\n*** End Patch",
      "one\r\ntwo\rTHREE\r\nfour\r\n",
    ));

  test("uses crlf for new trailing newline", () =>
    assertUpdated(
      "no_trailing_newline.txt",
      "one\r\ntwo",
      "*** Begin Patch\n*** Update File: no_trailing_newline.txt\n@@\n-one\n+ONE\n*** End Patch",
      "ONE\r\ntwo\r\n",
    ));

  test("moves file to new directory", async () => {
    await withTempDir(async (cwd) => {
      await mkdir(join(cwd, "old"), { recursive: true });
      await writeFile(join(cwd, "old/name.txt"), "old content\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: old/name.txt\n*** Move to: renamed/dir/name.txt\n@@\n-old content\n+new content\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM renamed/dir/name.txt",
      });
      expect(await readFile(join(cwd, "renamed/dir/name.txt"), "utf8")).toBe("new content\n");
      await expect(readFile(join(cwd, "old/name.txt"))).rejects.toThrow();
    });
  });

  test("rejects empty patch", async () => {
    await withTempDir(async (cwd) => {
      const outcome = await applyPatch(cwd, "*** Begin Patch\n*** End Patch");

      expect(outcome).toEqual({ isFailure: true, message: "No files were modified." });
    });
  });

  test("reports missing context", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "modify.txt"), "line1\nline2\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: modify.txt\n@@\n-missing\n+changed\n*** End Patch",
      );

      expect(outcome.isFailure).toBe(true);
      expect(outcome.message).toBe(
        "apply_patch verification failed: Failed to find expected lines in modify.txt:\nmissing",
      );
      expect(await readFile(join(cwd, "modify.txt"), "utf8")).toBe("line1\nline2\n");
    });
  });

  test("rejects missing file delete", async () => {
    await withTempDir(async (cwd) => {
      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Delete File: missing.txt\n*** End Patch",
      );

      expect(outcome.isFailure).toBe(true);
      expect(outcome.message).toContain(
        "apply_patch verification failed: Failed to read missing.txt: No such file or directory",
      );
    });
  });

  test("rejects empty update hunk", async () => {
    await withTempDir(async (cwd) => {
      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: foo.txt\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: true,
        message:
          "apply_patch verification failed: invalid hunk at line 2, Update file hunk for path 'foo.txt' is empty",
      });
    });
  });

  test("requires existing file for update", async () => {
    await withTempDir(async (cwd) => {
      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: missing.txt\n@@\n-old\n+new\n*** End Patch",
      );

      expect(outcome.isFailure).toBe(true);
      expect(outcome.message).toContain(
        "apply_patch verification failed: Failed to read file to update missing.txt: No such file or directory",
      );
    });
  });

  test("move overwrites existing destination", async () => {
    await withTempDir(async (cwd) => {
      await mkdir(join(cwd, "old"), { recursive: true });
      await mkdir(join(cwd, "renamed/dir"), { recursive: true });
      await writeFile(join(cwd, "old/name.txt"), "from\n");
      await writeFile(join(cwd, "renamed/dir/name.txt"), "existing\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: old/name.txt\n*** Move to: renamed/dir/name.txt\n@@\n-from\n+new\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM renamed/dir/name.txt",
      });
      expect(await readFile(join(cwd, "renamed/dir/name.txt"), "utf8")).toBe("new\n");
    });
  });

  test("add overwrites existing file", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "duplicate.txt"), "old content\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Add File: duplicate.txt\n+new content\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nA duplicate.txt",
      });
      expect(await readFile(join(cwd, "duplicate.txt"), "utf8")).toBe("new content\n");
    });
  });

  test("delete directory fails", async () => {
    await withTempDir(async (cwd) => {
      await mkdir(join(cwd, "dir"));

      const outcome = await applyPatch(cwd, "*** Begin Patch\n*** Delete File: dir\n*** End Patch");

      expect(outcome.isFailure).toBe(true);
      expect(outcome.message).toContain("apply_patch verification failed: Failed to read dir");
    });
  });

  test("rejects invalid hunk header", async () => {
    await withTempDir(async (cwd) => {
      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Frobnicate File: foo\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: true,
        message:
          "apply_patch verification failed: invalid hunk at line 2, '*** Frobnicate File: foo' is not a valid hunk header. Valid hunk headers: '*** Add File: {path}', '*** Delete File: {path}', '*** Update File: {path}'",
      });
    });
  });

  test("updates file appends trailing newline", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "no_newline.txt"), "no newline at end");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: no_newline.txt\n@@\n-no newline at end\n+first line\n+second line\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM no_newline.txt",
      });
      expect(await readFile(join(cwd, "no_newline.txt"), "utf8")).toBe("first line\nsecond line\n");
    });
  });

  test("accepts relative and absolute paths", async () => {
    await withTempDir(async (cwd) => {
      const absoluteAdd = join(cwd, "absolute-add.txt");
      const absoluteDelete = join(cwd, "absolute-delete.txt");
      const absoluteUpdate = join(cwd, "absolute-update.txt");

      await writeFile(join(cwd, "relative-delete.txt"), "delete relative\n");
      await writeFile(absoluteDelete, "delete absolute\n");
      await writeFile(join(cwd, "relative-update.txt"), "relative old\n");
      await writeFile(absoluteUpdate, "absolute old\n");

      const outcome = await applyPatch(
        cwd,
        `*** Begin Patch
*** Add File: relative-add.txt
+relative add
*** Add File: ${absoluteAdd}
+absolute add
*** Delete File: relative-delete.txt
*** Delete File: ${absoluteDelete}
*** Update File: relative-update.txt
@@
-relative old
+relative new
*** Update File: ${absoluteUpdate}
@@
-absolute old
+absolute new
*** End Patch`,
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: `Success. Updated the following files:
A relative-add.txt
A ${absoluteAdd}
M relative-update.txt
M ${absoluteUpdate}
D relative-delete.txt
D ${absoluteDelete}`,
      });
      expect(await readFile(join(cwd, "relative-add.txt"), "utf8")).toBe("relative add\n");
      expect(await readFile(absoluteAdd, "utf8")).toBe("absolute add\n");
      expect(await readFile(join(cwd, "relative-update.txt"), "utf8")).toBe("relative new\n");
      expect(await readFile(absoluteUpdate, "utf8")).toBe("absolute new\n");
      await expect(readFile(join(cwd, "relative-delete.txt"))).rejects.toThrow();
      await expect(readFile(absoluteDelete)).rejects.toThrow();
    });
  });

  test("delete file removes the file", async () => {
    await withTempDir(async (cwd) => {
      const path = join(cwd, "del.txt");

      await writeFile(path, "x");

      const outcome = await applyPatch(
        cwd,
        `*** Begin Patch\n*** Delete File: ${path}\n*** End Patch`,
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: `Success. Updated the following files:\nD ${path}`,
      });
      await expect(readFile(path)).rejects.toThrow();
    });
  });

  test("update file hunk can move file", async () => {
    await withTempDir(async (cwd) => {
      const src = join(cwd, "src.txt");
      const dest = join(cwd, "dst.txt");

      await writeFile(src, "line\n");

      const outcome = await applyPatch(
        cwd,
        `*** Begin Patch\n*** Update File: ${src}\n*** Move to: ${dest}\n@@\n-line\n+line2\n*** End Patch`,
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: `Success. Updated the following files:\nM ${dest}`,
      });
      expect(await readFile(dest, "utf8")).toBe("line2\n");
      await expect(readFile(src)).rejects.toThrow();
    });
  });

  test("multiple update chunks apply to a single file", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "multi.txt"), "foo\nbar\nbaz\nqux\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: multi.txt\n@@\n foo\n-bar\n+BAR\n@@\n baz\n-qux\n+QUX\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM multi.txt",
      });
      expect(await readFile(join(cwd, "multi.txt"), "utf8")).toBe("foo\nBAR\nbaz\nQUX\n");
    });
  });

  test("update file hunk interleaved changes", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "interleaved.txt"), "a\nb\nc\nd\ne\nf\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: interleaved.txt\n@@\n a\n-b\n+B\n@@\n c\n d\n-e\n+E\n@@\n f\n+g\n*** End of File\n*** End Patch",
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: "Success. Updated the following files:\nM interleaved.txt",
      });
      expect(await readFile(join(cwd, "interleaved.txt"), "utf8")).toBe("a\nB\nc\nd\nE\nf\ng\n");
    });
  });

  test("pure addition chunk followed by removal", async () => {
    await withTempDir(async (cwd) => {
      await writeFile(join(cwd, "panic.txt"), "line1\nline2\nline3\n");

      const outcome = await applyPatch(
        cwd,
        "*** Begin Patch\n*** Update File: panic.txt\n@@\n+after-context\n+second-line\n@@\n line1\n-line2\n-line3\n+line2-replacement\n*** End Patch",
      );

      expect(outcome.isFailure).toBe(false);
      expect(await readFile(join(cwd, "panic.txt"), "utf8")).toBe(
        "line1\nline2-replacement\nafter-context\nsecond-line\n",
      );
    });
  });

  test("update line with unicode dash", async () => {
    await withTempDir(async (cwd) => {
      const path = join(cwd, "unicode.py");

      await writeFile(path, "import asyncio  # local import \u2013 avoids top\u2011level dep\n");

      const outcome = await applyPatch(
        cwd,
        `*** Begin Patch\n*** Update File: ${path}\n@@\n-import asyncio  # local import - avoids top-level dep\n+import asyncio  # HELLO\n*** End Patch`,
      );

      expect(outcome).toEqual({
        isFailure: false,
        message: `Success. Updated the following files:\nM ${path}`,
      });
      expect(await readFile(path, "utf8")).toBe("import asyncio  # HELLO\n");
    });
  });

  test("reports write errors", async () => {
    await withTempDir(async (cwd) => {
      const locked = join(cwd, "locked");

      await mkdir(locked);
      await chmod(locked, 0o555);

      try {
        const outcome = await applyPatch(
          cwd,
          "*** Begin Patch\n*** Add File: locked/new.txt\n+after\n*** End Patch",
        );

        expect(outcome.isFailure).toBe(true);
        expect(outcome.message).toContain("Failed to write file locked/new.txt");
      } finally {
        await chmod(locked, 0o755);
      }
    });
  });
});
