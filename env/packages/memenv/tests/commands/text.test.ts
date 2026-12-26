import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "../cli.ts";
import { bytes, expectResult, text } from "../sandbox.ts";

cli((run) => {
  test.each([
    {
      script: "cut -d: -f2,4-",
      input: "a:b:c:d:e\none::three\nplain\n",
      stdout: "b:d:e\n\nplain\n",
    },
    { script: "cut -s -d: -f1", input: "a:b\nplain\nc:d\n", stdout: "a\nc\n" },
    { script: "cut -c2-4", input: "abcde\nx\n1234\n", stdout: "bcd\n\n234\n" },
    { script: "cut -f 2-", input: "x\t\ty\nz\tend\nno tab\n", stdout: "\ty\nend\nno tab\n" },
    {
      script: "cut -d : -f 4-,2-3,2",
      input: "a:b:c:d:e\nx::z\nplain\n",
      stdout: "b:c:d:e\n:z\nplain\n",
    },
    { script: "sort", input: "2\n10\n2\n", stdout: "10\n2\n2\n" },
    { script: "sort -nru", input: "2\n10\n-3\n2\n", stdout: "10\n2\n-3\n" },
    { script: "sort -n", input: "2\n10\n-0.5\n-2\n2.1\n", stdout: "-2\n-0.5\n2\n2.1\n10\n" },
    { script: "sort -t: -k2,2n -s", input: "b:2\na:2\nc:1\n", stdout: "c:1\nb:2\na:2\n" },
    { script: "sort -t: -k2,2n -u", input: "b:2\na:02\nc:1\nd:2\n", stdout: "c:1\nb:2\n" },
    { script: "uniq", input: "a\na\nb\na\n", stdout: "a\nb\na\n" },
    { script: "uniq -d", input: "a\na\nb\nc\nc\nc\n", stdout: "a\nc\n" },
    { script: "uniq -iu", input: "a\nA\nb\nc\nc\n", stdout: "b\n" },
    { script: "tr 'a-z' 'A-Z'", input: "a-9z\n", stdout: "A-9Z\n" },
    { script: "tr -d '[:digit:]'", input: "a12 b3\n", stdout: "a b\n" },
    { script: "tr -s ' '", input: "a   b\t\tc", stdout: "a b\t\tc" },
    { script: "tr -s '[:blank:]' ' '", input: "a\tb  c\t  d", stdout: "a b c d" },
    { script: "tr -ds '\\r' '\\n'", input: "a\r\n\r\nb", stdout: "a\nb" },
    { script: "tr '\\000' '\\n'", input: "a\0b\0", stdout: "a\nb\n" },
  ])("$script transforms stdin", ({ script, input, stdout }) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/input", bytes(input));
        expectResult(yield* Memenv.runShell(script + " < input"), stdout);
      }),
    ),
  );

  test("tr -s squeezes a run split across writes to a pipe", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/left", bytes("one\n\n"));
        yield* fs.write("/right", bytes("\n\ntwo\n"));
        expectResult(yield* Memenv.runShell("cat left right | tr -s '\\n'"), "one\ntwo\n");
      }),
    ));

  test("uniq -c counts each consecutive run separately", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/input", bytes("a\na\nb\na\n"));

        const result = yield* ProcessEnv.run({ program: "uniq", args: ["-c", "input"] });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(result.stderr).toHaveLength(0);
        expect(text(result.stdout).trim().split(/\s+/)).toEqual(["2", "a", "1", "b", "1", "a"]);
      }),
    ));

  test("sort orders lines across files with and without a final newline", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/left", bytes("z\nc"));
        yield* fs.write("/right", bytes("b\na\n"));
        expectResult(
          yield* ProcessEnv.run({ program: "sort", args: ["left", "right"] }),
          "a\nb\nc\nz\n",
        );
      }),
    ));

  test("sort -u can write back to the input file without truncating it first", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/manifest", bytes("z\na\nz"));
        expectResult(
          yield* ProcessEnv.run({ program: "sort", args: ["-u", "-o", "manifest", "manifest"] }),
          "",
        );
        expect(yield* FileSystemEnv.readFile("/manifest")).toEqual(bytes("a\nz\n"));
      }),
    ));

  test("cut, sort and uniq compose as a pipeline without a final input newline", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/events", bytes("warn:a\ninfo:b\nwarn:c"));
        expectResult(yield* Memenv.runShell("cut -d: -f1 events | sort | uniq"), "info\nwarn\n");
      }),
    ));

  test("sort and uniq keep groups intact across multiple pages and concurrent sorts", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const values = Array.from({ length: 1000 }, (_, i) => String(i));
        const input = values.toReversed().join("\n") + "\n" + "500\n".repeat(1024);

        yield* fs.write("/data", bytes(input));
        expectResult(
          yield* Memenv.runShell("sort data | uniq | sort -n"),
          values.join("\n") + "\n",
        );
        expectResult(yield* Memenv.runShell("sort data | uniq -d"), "500\n");
      }),
    ));
});
