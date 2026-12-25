import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

test.each([
  {
    script: "cut -d: -f2,4-",
    input: "a:b:c:d:e\none::three\nplain\n",
    stdout: "b:d:e\n\nplain\n",
  },
  { script: "cut -s -d: -f1", input: "a:b\nplain\nc:d\n", stdout: "a\nc\n" },
  { script: "cut -c2-4", input: "abcde\nx\n1234\n", stdout: "bcd\n\n234\n" },
  { script: "sort", input: "2\n10\n2\n", stdout: "10\n2\n2\n" },
  { script: "sort -nru", input: "2\n10\n-3\n2\n", stdout: "10\n2\n-3\n" },
  { script: "sort -t: -k2,2n -s", input: "b:2\na:2\nc:1\n", stdout: "c:1\nb:2\na:2\n" },
  { script: "uniq", input: "a\na\nb\na\n", stdout: "a\nb\na\n" },
  { script: "uniq -d", input: "a\na\nb\nc\nc\nc\n", stdout: "a\nc\n" },
  { script: "uniq -iu", input: "a\nA\nb\nc\nc\n", stdout: "b\n" },
  { script: "tr 'a-z' 'A-Z'", input: "a-9z\n", stdout: "A-9Z\n" },
  { script: "tr -d '[:digit:]'", input: "a12 b3\n", stdout: "a b\n" },
  { script: "tr -s ' '", input: "a   b\t\tc", stdout: "a b\t\tc" },
  { script: "sed -n '2,3p'", input: "a\nb\nc\nd\n", stdout: "b\nc\n" },
  { script: "sed 's/x/y/g; /^#/d'", input: "#x\nxx\nz\n", stdout: "yy\nz\n" },
  { script: "awk -F: '$2 >= 10 {print $1, $NF}'", input: "a:3:x\nb:12:y\n", stdout: "b y\n" },
  { script: "awk '{sum += $2} END {print NR, sum}'", input: "a  3\nb\t-1\n", stdout: "2 2\n" },
])("$script transforms stdin", ({ script, input, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/input", bytes(input));
      expectResult(yield* Memenv.runShell(script + " < input"), stdout);
    }),
  ),
);

test("uniq -c counts each consecutive run separately", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/input", bytes("a\na\nb\na\n"));

      const result = yield* ProcessEnv.run({ program: "uniq", args: ["-c", "input"] });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout).trim().split(/\s+/)).toEqual(["2", "a", "1", "b", "1", "a"]);
    }),
  ));

test("sort orders lines across files with and without a final newline", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/left", bytes("z\nc"));
      yield* fs.write("/right", bytes("b\na\n"));
      expectResult(
        yield* ProcessEnv.run({ program: "sort", args: ["left", "right"] }),
        "a\nb\nc\nz\n",
      );
    }),
  ));

test("cut, sort and uniq compose as a pipeline without a final input newline", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/events", bytes("warn:a\ninfo:b\nwarn:c"));
      expectResult(yield* Memenv.runShell("cut -d: -f1 events | sort | uniq"), "info\nwarn\n");
    }),
  ));
