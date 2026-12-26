import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "../cli.ts";
import { bytes, expectResult, text } from "../sandbox.ts";

cli((run) => {
  test("cat inserts stdin between files without adding separators or decoding bytes", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/work");
        yield* fs.write("/work/a b", Uint8Array.of(255, 0));
        yield* fs.write("/work/end", Uint8Array.of(128));

        const result = yield* Memenv.runShell("printf XY | cat 'a b' - end", {
          directory: "/work",
        });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(result.stderr).toHaveLength(0);
        expect(result.stdout).toEqual(Uint8Array.of(255, 0, 88, 89, 128));
      }),
    ));

  test("cat reports a missing operand but still copies files on both sides of it", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a", bytes("first"));
        yield* fs.write("/b", bytes("last"));

        const result = yield* ProcessEnv.run({ program: "cat", args: ["a", "missing", "b"] });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
        expect(text(result.stderr)).toContain("missing");
        expect(text(result.stdout)).toBe("firstlast");
      }),
    ));

  test("cat -n numbers empty lines and continues numbering across files", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a", bytes("one\n\n"));
        yield* fs.write("/b", bytes("last"));
        expectResult(
          yield* ProcessEnv.run({ program: "cat", args: ["-n", "a", "b"] }),
          "     1\tone\n     2\t\n     3\tlast",
        );
      }),
    ));

  const twelve = "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n";

  for (const program of ["head", "tail"] as const) {
    test.each([
      {
        input: twelve,
        args: [],
        head: "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n",
        tail: "3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n",
      },
      { input: "a\n\nb", args: ["-n", "2"], head: "a\n\n", tail: "\nb" },
      { input: "a\nb\n", args: ["-n", "1"], head: "a\n", tail: "b\n" },
      { input: "a\nb", args: ["-n", "3"], head: "a\nb", tail: "a\nb" },
      { input: "abc", args: ["-n", "0"], head: "", tail: "" },
      { input: "", args: ["-n", "1"], head: "", tail: "" },
    ])(program + " reads the same lines from files and pipes for $args on '$input'", (example) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;
          const { input, args } = example;

          yield* fs.write("/lines", bytes(input));

          const file = yield* ProcessEnv.run({ program, args: [...args, "lines"] });
          const script = ["cat lines |", program, ...args].join(" ");

          expectResult(file, example[program]);
          expect(yield* Memenv.runShell(script)).toEqual(file);
        }),
      ),
    );
  }

  test.each(["head", "tail"])("%s keeps a long line intact across multiple reads", (program) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const line = "中".repeat(100000);
        const input = "first\n" + line + "\nlast";
        const stdout = program === "head" ? "first\n" + line + "\n" : line + "\nlast";

        yield* fs.write("/long", bytes(input));
        expectResult(yield* ProcessEnv.run({ program, args: ["-n", "2", "long"] }), stdout);
        expectResult(yield* Memenv.runShell("cat long | " + program + " -n 2 -"), stdout);
      }),
    ),
  );

  test.each([
    { program: "head", args: ["-n", "-1"], stdout: "a\nb\nc\n" },
    { program: "tail", args: ["-n", "+2"], stdout: "b\nc\nd\n" },
    { program: "head", args: ["-n2"], stdout: "a\nb\n" },
    { program: "tail", args: ["-n2"], stdout: "c\nd\n" },
    { program: "head", args: ["-c0"], stdout: "" },
    { program: "head", args: ["-c3"], stdout: "a\nb" },
    { program: "head", args: ["-c", "20"], stdout: "a\nb\nc\nd\n" },
    { program: "head", args: ["-c", "-3"], stdout: "a\nb\nc" },
  ])("$program supports the count syntax $args", ({ program, args, stdout }) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("a\nb\nc\nd\n"));
        expectResult(yield* ProcessEnv.run({ program, args: [...args, "data"] }), stdout);
      }),
    ),
  );

  test.each(["head", "tail"])("%s -c counts bytes even inside a multibyte character", (program) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const data = bytes("中");
        const expected = program === "head" ? data.slice(0, 2) : data.slice(1);

        yield* fs.write("/input", data);

        const file = yield* ProcessEnv.run({ program, args: ["-c", "2", "input"] });
        const pipe = yield* Memenv.runShell("cat input | " + program + " -c 2");

        for (const result of [file, pipe]) {
          expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
          expect(result.stderr).toHaveLength(0);
          expect(result.stdout).toEqual(expected);
        }
      }),
    ),
  );

  test.each([
    { args: ["-c", "2"], stdout: "==> a <==\non\n==> b <==\ntw" },
    { args: ["-qc2"], stdout: "ontw" },
  ])(
    "head $args resets the byte limit for each input without padding short lines",
    ({ args, stdout }) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/a", bytes("one\n"));
          yield* fs.write("/b", bytes("two\n"));
          expectResult(
            yield* ProcessEnv.run({ program: "head", args: [...args, "a", "b"] }),
            stdout,
          );
        }),
      ),
  );

  test.each([
    { count: 2, stdout: "abc" },
    { count: 7, stdout: "" },
  ])("head -c -$count omits the last $count bytes of a pipe", async ({ count, stdout }) => {
    expectResult(await run(Memenv.runShell("printf abcde | head -c -" + count)), stdout);
  });

  test("head -c rejects a fractional byte count even when a file is named -c", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/-c", bytes("literal"));
        yield* fs.write("/data", bytes("input"));

        const result = yield* ProcessEnv.run({ program: "head", args: ["-c", "1.5", "data"] });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
        expect(result.stdout).toHaveLength(0);
        expect(text(result.stderr)).toContain("1.5");
      }),
    ));

  test("head -c stops at the requested byte across multiple reads from a pipe", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const data = Uint8Array.from({ length: 1024 * 1024 + 256 }, (_, i) => i % 256);
        const count = 1024 * 1024 + 1;

        yield* fs.write("/data", data);

        const result = yield* Memenv.runShell("cat data | head -c " + count);

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(result.stderr).toHaveLength(0);
        expect(Buffer.compare(result.stdout, data.subarray(0, count))).toBe(0);
      }),
    ));

  test.each(["head", "tail"])("%s labels each named input unless -q is supplied", (program) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a", bytes("one\n"));
        yield* fs.write("/b", bytes("two\n"));
        expectResult(
          yield* ProcessEnv.run({ program, args: ["a", "b"] }),
          "==> a <==\none\n\n==> b <==\ntwo\n",
        );
        expectResult(yield* ProcessEnv.run({ program, args: ["-q", "a", "b"] }), "one\ntwo\n");
      }),
    ),
  );

  test("cat -n keeps one number for a long line continued in the next file", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const first = "x".repeat(130000);

        yield* fs.write("/a", bytes(first));
        yield* fs.write("/b", bytes("z\nnext\n"));
        expectResult(
          yield* Memenv.runShell("cat -n a b"),
          "     1\t" + first + "z\n     2\tnext\n",
        );
      }),
    ));

  test.each([
    { args: "head -c -70000", start: 0, end: 130000 },
    { args: "tail -c 70000", start: 130000, end: 200000 },
    { args: "tail -c +70000", start: 69999, end: 200000 },
    { args: "tail -c 300000", start: 0, end: 200000 },
  ])("$args spans multiple blocks on disk and in a pipe", ({ args, start, end }) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const data = Uint8Array.from({ length: 200000 }, (_, i) => i % 251);

        yield* fs.write("/data", data);

        for (const script of [args + " data", "cat data | " + args]) {
          const result = yield* Memenv.runShell(script);

          expect(result.exit).toMatchObject({ code: 0 });
          expect(result.stderr).toHaveLength(0);
          expect(Buffer.compare(result.stdout, data.subarray(start, end))).toBe(0);
        }
      }),
    ),
  );
});
