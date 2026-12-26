import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "../cli.ts";
import { bytes, expectResult, text } from "../sandbox.ts";

cli((run) => {
  test.each([
    { args: ["-rnF", "ERROR", "logs"], rows: ["logs/a:2:ERROR A", "logs/sub/b:1:ERROR B"] },
    { args: ["-Rc", "ERROR", "logs"], rows: ["logs/a:1", "logs/sub/b:1", "logs/sub/c:0"] },
    { args: ["-rlF", "ERROR", "logs"], rows: ["logs/a", "logs/sub/b"] },
  ])(
    "grep $args recurses only under the given root and restarts counts per file",
    ({ args, rows }) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("A.B\n\naxb\na.b"));
        expectResult(yield* ProcessEnv.run({ program: "grep", args: [...args, "data"] }), stdout);
      }),
    ),
  );

  test("grep -F finds a literal spanning an append and counts matching lines once", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/log", bytes("ok\nER"));
        expectResult(yield* Memenv.runShell("printf 'ROR\\nERROR ERROR\\nok\\n' >> log"), "");
        expectResult(yield* Memenv.runShell("grep -nF ERROR log"), "2:ERROR\n3:ERROR ERROR\n");
        expectResult(yield* Memenv.runShell("grep -cF ERROR log"), "2\n");
      }),
    ));

  test("grep accepts a dash-prefixed pattern after -- and reads explicit stdin", async () => {
    expectResult(
      await run(Memenv.runShell("printf 'ok\\n-error\\n' | grep -F -- -error -")),
      "-error\n",
    );
  });

  test("grep -c prints zero with status 1 for an empty input", async () => {
    expectResult(await run(ProcessEnv.run({ program: "grep", args: ["-c", ".*"] })), "0\n", 1);
  });

  test.each([
    { args: ["a+"], stdout: "a+\n" },
    { args: ["-E", "a+"], stdout: "a+\naaa\n" },
    { args: ["-Fx", "a"], stdout: "" },
    { args: ["-oE", "[0-9]+"], stdout: "12\n34\n" },
    { args: ["-m", "1", "a"], stdout: "a+\n" },
  ])("grep interprets pattern and match selection options $args", ({ args, stdout }) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("hit\n"));
        expectResult(
          yield* ProcessEnv.run({ program: "grep", args: ["-q", pattern, "data"] }),
          "",
          code,
        );
      }),
    ),
  );

  test("grep -qiF reads a pipe and suppresses matching lines", async () => {
    expectResult(await run(Memenv.runShell("printf 'ok\\nA.B' | grep -qiF a.b")), "");
  });

  test.each(["-q", "-ql"])("grep %s stops before a missing file after the first match", (flag) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("hit\nhit\n"));
        expectResult(
          yield* ProcessEnv.run({ program: "grep", args: [flag, "hit", "data", "missing"] }),
          "",
        );
      }),
    ),
  );

  test("grep -lc prints the matching filename once and still reports later read errors", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("hit\nhit\n"));

        const result = yield* ProcessEnv.run({
          program: "grep",
          args: ["-lc", "hit", "data", "missing"],
        });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 2 });
        expect(text(result.stdout)).toBe("data\n");
        expect(text(result.stderr)).toContain("missing");
      }),
    ));

  test("grep -l labels matching stdin once", async () => {
    expectResult(
      await run(Memenv.runShell("printf 'hit\\nhit\\n' | grep -l hit")),
      "(standard input)\n",
    );
  });

  test.each([
    { flag: "-q", pattern: "hit", code: 0, stdout: "" },
    { flag: "-q", pattern: "absent", code: 2, stdout: "" },
    { flag: "-l", pattern: "hit", code: 2, stdout: "data\n" },
  ])(
    "grep $flag $pattern reports an earlier read error and exits with $code",
    ({ flag, pattern, code, stdout }) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/data", bytes("hit\n"));

          const result = yield* ProcessEnv.run({
            program: "grep",
            args: [flag, pattern, "missing", "data"],
          });

          expect(result.exit).toMatchObject({ _tag: "Exited", code });
          expect(text(result.stderr)).toContain("missing");
          expect(text(result.stdout)).toBe(stdout);
        }),
      ),
  );

  test.each([
    { pattern: "hit", stdout: "z log\na\n", code: 0 },
    { pattern: "absent", stdout: "", code: 1 },
  ])(
    "grep -l $pattern lists each matching file once in operand order",
    ({ pattern, stdout, code }) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/z log", bytes("hit\nhit\n"));
          yield* fs.write("/b", bytes("ok\n"));
          yield* fs.write("/a", bytes("hit"));
          expectResult(
            yield* ProcessEnv.run({ program: "grep", args: ["-l", pattern, "z log", "b", "a"] }),
            stdout,
            code,
          );
        }),
      ),
  );

  test("grep coalesces overlapping context and preserves the line numbers of matches", async () => {
    expectResult(
      await run(Memenv.runShell("printf 'a\\nhit\\nb\\nhit\\nc\\n' | grep -nC1 hit")),
      "1-a\n2:hit\n3-b\n4:hit\n5-c\n",
    );
  });

  test("a pipe and a substitution have their own stdout inside a redirected group", async () => {
    expectResult(
      await run(
        Memenv.runShell(
          'echo hit > data; { grep hit data | wc -l; echo "$(grep hit data)"; } >> data; cat data',
        ),
      ),
      "hit\n1\nhit\n",
    );
  });
});
