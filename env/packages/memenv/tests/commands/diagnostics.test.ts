import { ProcessEnv } from "@trajs/env";
import { expect, test } from "vite-plus/test";

import { cli } from "../cli.ts";
import { text } from "../sandbox.ts";

cli((run) => {
  test.each([
    { program: "printf", args: [] },
    { program: "cat", args: ["--invalid"] },
    { program: "head", args: ["-n"] },
    { program: "tail", args: ["-n", "1.5"] },
    { program: "mkdir", args: [] },
    { program: "rm", args: [] },
    { program: "cp", args: ["a"] },
    { program: "mv", args: ["a"] },
    { program: "find", args: ["-name"] },
    { program: "find", args: ["-type", "x"] },
    { program: "wc", args: ["--invalid"] },
    { program: "grep", args: [] },
    { program: "grep", args: ["--invalid", "hit"] },
    { program: "ls", args: ["--invalid"] },
    { program: "pwd", args: ["--invalid"] },
    { program: "basename", args: [] },
    { program: "dirname", args: [] },
    { program: "cut", args: ["-f", "0"] },
    { program: "cut", args: ["-d", "::", "-f2"] },
    { program: "cut", args: ["-c1-", "-f2"] },
    { program: "sort", args: ["--invalid"] },
    { program: "uniq", args: ["--invalid"] },
    { program: "tr", args: ["a-z"] },
  ])("$program rejects invalid arguments $args with a diagnostic", async ({ program, args }) => {
    const result = await run(ProcessEnv.run({ program, args }));

    expect(result.exit).toMatchObject({
      _tag: "Exited",
      code: ["ls", "grep", "sort"].includes(program) ? 2 : 1,
    });

    expect(result.stdout).toHaveLength(0);
    expect(text(result.stderr).trim()).not.toBe("");
  });

  test.each([
    { program: "cat", args: ["missing"] },
    { program: "head", args: ["-n", "1", "missing"] },
    { program: "tail", args: ["-n", "1", "missing"] },
    { program: "rm", args: ["missing"] },
    { program: "ls", args: ["missing"] },
    { program: "find", args: ["missing"] },
    { program: "wc", args: ["-c", "missing"] },
    { program: "sort", args: ["missing"] },
    { program: "uniq", args: ["missing"] },
    { program: "cut", args: ["-f", "1", "missing"] },
    { program: "grep", args: ["-r", "hit", "missing"] },
  ])("$program identifies the missing operand on stderr", async ({ program, args }) => {
    const result = await run(ProcessEnv.run({ program, args }));

    expect(result.exit).toMatchObject({
      _tag: "Exited",
      code: ["ls", "grep", "sort"].includes(program) ? 2 : 1,
    });
    expect(result.stdout).toHaveLength(0);
    expect(text(result.stderr)).toContain("missing");
  });
});
