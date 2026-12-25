import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

test.each([
  { args: ["-rnF", "ERROR", "logs"], rows: ["logs/a:2:ERROR A", "logs/sub/b:1:ERROR B"] },
  { args: ["-Rc", "ERROR", "logs"], rows: ["logs/a:1", "logs/sub/b:1", "logs/sub/c:0"] },
])("grep $args recurses only under the given root and restarts counts per file", ({ args, rows }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/work/logs/sub", { recursive: true });
      yield* fs.write("/work/logs/a", bytes("ok\nERROR A\n"));
      yield* fs.write("/work/logs/sub/b", bytes("ERROR B\n"));
      yield* fs.write("/work/logs/sub/c", bytes("ok\n"));
      yield* fs.write("/work/logs-old", bytes("ERROR outside\n"));

      const result = yield* ProcessEnv.run({ program: "grep", directory: "/work", args });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout).trimEnd().split("\n").toSorted()).toEqual(rows);
    }),
  ),
);

test.each([
  { args: ["-inF", "a.b"], stdout: "1:A.B\n4:a.b\n" },
  { args: ["-vnF", "a.b"], stdout: "1:A.B\n2:\n3:axb\n" },
  { args: ["-n", "^$"], stdout: "2:\n" },
  { args: ["-cF", ""], stdout: "4\n" },
  { args: ["-nE", "^a.b$"], stdout: "3:axb\n4:a.b\n" },
])("grep handles blank lines and an unterminated last line with $args", ({ args, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes("A.B\n\naxb\na.b"));
      expectResult(yield* ProcessEnv.run({ program: "grep", args: [...args, "data"] }), stdout);
    }),
  ),
);

test("grep -F finds a literal spanning an append and counts matching lines once", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/log", bytes("ok\nER"));
      expectResult(yield* Memenv.runShell("printf 'ROR\\nERROR ERROR\\nok\\n' >> log"), "");
      expectResult(yield* Memenv.runShell("grep -nF ERROR log"), "2:ERROR\n3:ERROR ERROR\n");
      expectResult(yield* Memenv.runShell("grep -cF ERROR log"), "2\n");
    }),
  ));

test("grep accepts a dash-prefixed pattern after -- and reads explicit stdin", async () => {
  expectResult(
    await inSandbox(Memenv.runShell("printf 'ok\\n-error\\n' | grep -F -- -error -")),
    "-error\n",
  );
});

test("grep -c prints zero with status 1 for an empty input", async () => {
  expectResult(await inSandbox(ProcessEnv.run({ program: "grep", args: ["-c", ".*"] })), "0\n", 1);
});

test.each([
  { args: ["a+"], stdout: "a+\n" },
  { args: ["-E", "a+"], stdout: "a+\naaa\n" },
  { args: ["-Fx", "a"], stdout: "" },
  { args: ["-oE", "[0-9]+"], stdout: "12\n34\n" },
  { args: ["-m", "1", "a"], stdout: "a+\n" },
])("grep interprets pattern and match selection options $args", ({ args, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes("a+\naaa\n12 34\n"));

      const result = yield* ProcessEnv.run({ program: "grep", args: [...args, "data"] });

      expectResult(result, stdout, stdout ? 0 : 1);
    }),
  ),
);

test.each([
  { args: ["-C", "1"], stdout: "a\nhit\nc\n--\nf\nhit\nh\n" },
  { args: ["-nB", "1"], stdout: "1-a\n2:hit\n--\n6-f\n7:hit\n" },
  { args: ["-A", "1"], stdout: "hit\nc\n--\nhit\nh\n" },
])("grep $args separates disjoint groups of context", ({ args, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes("a\nhit\nc\nd\ne\nf\nhit\nh\n"));
      expectResult(
        yield* ProcessEnv.run({ program: "grep", args: [...args, "hit", "data"] }),
        stdout,
      );
    }),
  ),
);

test.each([
  { pattern: "hit", code: 0 },
  { pattern: "missing", code: 1 },
])("grep -q $pattern reports only the match status", ({ pattern, code }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/data", bytes("hit\n"));
      expectResult(
        yield* ProcessEnv.run({ program: "grep", args: ["-q", pattern, "data"] }),
        "",
        code,
      );
    }),
  ),
);
