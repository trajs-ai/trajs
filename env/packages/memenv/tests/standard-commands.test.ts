import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli, Root } from "./cli.ts";
import { bytes, expectResult, text } from "./sandbox.ts";

cli((run) => {
  test.each([
    { program: "echo", args: ["a", "b"], stdout: "a b\n" },
    { program: "printf", args: ["%s:%s\\n", "a", "b"], stdout: "a:b\n" },
    { program: "pwd", args: [], stdout: "" },
    { program: "cat", args: ["b", "a"], stdout: "z\na\nb\nc\n" },
    { program: "head", args: ["-n", "2", "a"], stdout: "a\nb\n" },
    { program: "tail", args: ["-n", "2", "a"], stdout: "b\nc\n" },
    { program: "ls", args: ["-1", "."], stdout: "a\nb\n" },
    { program: "find", args: [".", "-type", "f", "-name", "a"], stdout: "./a\n" },
  ])("$program works directly without a shell", ({ program, args, stdout }) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/b", bytes("z\n"));
        yield* fs.write("/a", bytes("a\nb\nc\n"));

        expectResult(
          yield* ProcessEnv.run({ program, args }),
          program === "pwd" ? (yield* Root) + "\n" : stdout,
        );
      }),
    ),
  );

  test("mkdir, cp, mv and rm mutate the same tree seen by FileSystemEnv", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/source", bytes("content"));

        expectResult(
          yield* Memenv.runShell(
            "mkdir -p work/sub && cp source work/sub/copy && mv work/sub/copy work/result",
          ),
          "",
        );
        expect(yield* FileSystemEnv.exists("/work/sub/copy")).toBe(false);
        expect(yield* FileSystemEnv.readFile("/work/result")).toEqual(bytes("content"));

        expectResult(yield* Memenv.runShell("rm source && rm -r work"), "");
        expect(yield* fs.readDirectory("/")).toEqual([]);
      }),
    ));

  test("find walks only the requested subtree and respects literal path prefixes", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/a%_/sub", { recursive: true });
        yield* fs.makeDirectory("/abc");
        yield* fs.write("/a%_/sub/a.log", bytes("a"));
        yield* fs.write("/a%_/b.txt", bytes("b"));
        yield* fs.write("/abc/c.log", bytes("c"));

        expectResult(yield* Memenv.runShell("find a%_ -type f -name '*.log'"), "a%_/sub/a.log\n");
      }),
    ));

  test.each([
    ["-c", 10],
    ["-l", 1],
    ["-w", 3],
  ] as const)(
    "wc %s counts a stream with UTF-8 and a final unterminated line",
    async (flag, expected) => {
      const result = await run(Memenv.runShell("printf '中 a\\nlast' | wc " + flag));

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout).trim()).toBe(String(expected));
    },
  );

  test("cat and redirection preserve binary data across a large same-sandbox pipeline", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const data = Uint8Array.from({ length: 2 * 1024 * 1024 + 1 }, (_, index) => index % 256);

        yield* fs.write("/input", data);
        expectResult(yield* Memenv.runShell("cat input | cat > copy"), "");

        const result = yield* FileSystemEnv.readFile("/copy");

        expect(Buffer.compare(result, data)).toBe(0);
      }),
    ));

  test("wc counts bytes and newlines from a named file after it is overwritten", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("unused\n".repeat(4096)));
        yield* fs.write("/data", bytes("中\na\nz"));

        const result = yield* ProcessEnv.run({ program: "wc", args: ["-lc", "data"] });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(text(result.stdout).trim().split(/\s+/)).toEqual(["2", "7", "data"]);
      }),
    ));
});
