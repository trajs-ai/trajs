import { join } from "node:path";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli, Root } from "../cli.ts";
import { expectResult, text } from "../sandbox.ts";

cli((run) => {
  test("cd uses HOME with no operand and cd - returns to the previous directory", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        const root = yield* Root;
        yield* fs.makeDirectory("/home");
        yield* fs.makeDirectory("/work");

        const result = yield* Memenv.runShell("cd && pwd && cd - && pwd", {
          directory: "/work",
          environment: { HOME: join(root, "home") },
        });

        expectResult(
          result,
          [join(root, "home"), join(root, "work"), join(root, "work"), ""].join("\n"),
        );
      }),
    ));

  test("a failed cd leaves the working directory intact", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/work");

        const result = yield* Memenv.runShell("cd missing || pwd", { directory: "/work" });

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(text(result.stderr)).toContain("missing");
        expect(text(result.stdout)).toBe(join(yield* Root, "work") + "\n");
      }),
    ));

  test.each([
    { script: "X=local; bash -c 'echo \"$X\"'", stdout: "\n" },
    { script: "X=first; export X && X=next && bash -c 'echo \"$X\"'", stdout: "next\n" },
    { script: "export X='two words' && sh -c 'echo \"$X\"'", stdout: "two words\n" },
    {
      script: 'export X=outer && (export X=inner; echo "$X") && echo "$X"',
      stdout: "inner\nouter\n",
    },
  ])("shell variables and export in $script", async ({ script, stdout }) => {
    expectResult(await run(Memenv.runShell(script)), stdout);
  });

  test("export rejects an invalid variable name", async () => {
    const result = await run(Memenv.runShell("export 1bad=value"));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
    expect(text(result.stderr)).toContain("1bad");
    expect(result.stdout).toHaveLength(0);
  });

  test.each([
    {
      script: "if printf ok | grep -F ok > match; then cat match; else echo no; fi",
      stdout: "ok\n",
    },
    { script: "if printf ok | grep -F absent; then echo yes; else echo no; fi", stdout: "no\n" },
    { script: "for x in a 'b c'; do echo \"$x\"; done", stdout: "a\nb c\n" },
    { script: 'x=go; while [ "$x" = go ]; do echo once; x=stop; done', stdout: "once\n" },
  ])("shell control flow in $script", async ({ script, stdout }) => {
    expectResult(await run(Memenv.runShell(script)), stdout);
  });
});
