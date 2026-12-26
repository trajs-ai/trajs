import { join } from "node:path";

import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli, Root } from "../cli.ts";
import { expectResult, text } from "../sandbox.ts";

cli((run) => {
  test.each([
    { args: [], stdout: "\n" },
    { args: ["-ne", "x\ty\\nz", "\\x21"], stdout: "x\ty\nz !" },
    { args: ["-E", "a\\tb"], stdout: "a\\tb\n" },
    { args: ["-n"], stdout: "" },
    { args: ["-n", "a b", "", "中"], stdout: "a b  中" },
    { args: ["$HOME", "-n", "*.txt", "a\\nb"], stdout: "$HOME -n *.txt a\\nb\n" },
  ])("echo handles flags, escapes and empty arguments in $args", async ({ args, stdout }) => {
    expectResult(await run(ProcessEnv.run({ program: "echo", args })), stdout);
  });

  test.each([
    { args: ["%s=%d%%\\n", "A", "5", "B", "-3"], stdout: "A=5%\nB=-3%\n" },
    { args: ["%04d %.3s\\n", "7", "abcdef"], stdout: "0007 abc\n" },
    { args: ["%b", "\\x41\\0102\\n"], stdout: "AB\n" },
    { args: ["[%s:%d]", "a", "1", "b"], stdout: "[a:1][b:0]" },
    { args: ["%s\\t%b", "a\\nb", "a\\nb\\r\\0"], stdout: "a\\nb\ta\nb\r\0" },
    { args: ["%%\\\\\\n"], stdout: "%\\\n" },
  ])("printf applies conversions and escapes in $args", async ({ args, stdout }) => {
    expectResult(await run(ProcessEnv.run({ program: "printf", args })), stdout);
  });

  test("pwd reports the normalized working directory, including changes made by cd", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const root = yield* Root;
        const directory = "/work/sub/../.";

        yield* fs.makeDirectory("/work/sub", { recursive: true });
        expectResult(
          yield* ProcessEnv.run({ program: "pwd", directory }),
          join(root, "work") + "\n",
        );
        expectResult(
          yield* Memenv.runShell("cd sub && pwd", { directory }),
          join(root, "work/sub") + "\n",
        );
        expectResult(yield* ProcessEnv.run({ program: "pwd" }), root + "\n");
      }),
    ));

  test("printf diagnoses invalid numbers and still prints the converted value", async () => {
    const result = await run(ProcessEnv.run({ program: "printf", args: ["%d", "invalid"] }));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
    expect(text(result.stderr)).toContain("invalid");
    expect(text(result.stdout)).toBe("0");
  });
});
