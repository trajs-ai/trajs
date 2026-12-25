import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

const events = '{"name":"a","n":2}\n{"name":"中","n":3}\n{"name":"b","n":0}';

test.each([
  { args: ["-r", "select(.n > 1) | .name"], stdout: "a\n中\n" },
  { args: ["-c", "[.name, .n]"], stdout: '["a",2]\n["中",3]\n["b",0]\n' },
  { args: ["-s", "map(.n) | add"], stdout: "5\n" },
  { args: ["-r", "--arg", "key", "中", "select(.name == $key) | .n"], stdout: "3\n" },
])("jq processes each JSONL record or slurps the whole input with $args", ({ args, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/events.jsonl", bytes(events));
      expectResult(
        yield* ProcessEnv.run({ program: "jq", args: [...args, "events.jsonl"] }),
        stdout,
      );
    }),
  ),
);

test.each([
  { filter: "0", stdout: "0\n", code: 0 },
  { filter: "false", stdout: "false\n", code: 1 },
  { filter: "null", stdout: "null\n", code: 1 },
  { filter: "empty", stdout: "", code: 4 },
])("jq -e distinguishes $filter from other results", async ({ filter, stdout, code }) => {
  const result = await inSandbox(ProcessEnv.run({ program: "jq", args: ["-ne", filter] }));

  expectResult(result, stdout, code);
});

test("jq reads a multiline JSON document from stdin and emits raw strings", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes('{\n  "items": [{"id": "one"}, {}]\n}\n'));
      expectResult(
        yield* Memenv.runShell("jq -r '.items[] | .id // \"none\"' < data"),
        "one\nnone\n",
      );
    }),
  ));

test("jq reports malformed JSON after emitting earlier complete records", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/bad", bytes('{"id":1}\n{"id":'));

      const result = yield* ProcessEnv.run({ program: "jq", args: [".id", "bad"] });

      expect(result.exit).toMatchObject({ _tag: "Exited" });
      expect(result.exit).not.toMatchObject({ code: 0 });
      expect(text(result.stdout)).toBe("1\n");
      expect(text(result.stderr)).toMatch(/parse|json/i);
    }),
  ));
