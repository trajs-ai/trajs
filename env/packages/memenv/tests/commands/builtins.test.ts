import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { expectResult, inSandbox, text } from "../sandbox.ts";

test("cd uses HOME with no operand and cd - returns to the previous directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/home");
      yield* fs.makeDirectory("/work");

      const result = yield* Memenv.runShell("cd && pwd && cd - && pwd", {
        directory: "/work",
        environment: { HOME: "/home" },
      });

      expectResult(result, "/home\n/work\n/work\n");
    }),
  ));

test("a failed cd leaves the working directory intact", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/work");

      const result = yield* Memenv.runShell("cd missing || pwd", { directory: "/work" });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(text(result.stderr)).toContain("missing");
      expect(text(result.stdout)).toBe("/work\n");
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
  expectResult(await inSandbox(Memenv.runShell(script)), stdout);
});

test("export rejects an invalid variable name", async () => {
  const result = await inSandbox(Memenv.runShell("export 1bad=value"));

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
  expect(text(result.stderr)).toContain("1bad");
  expect(result.stdout).toHaveLength(0);
});

test.each([
  { script: "if printf ok | grep -F ok > match; then cat match; else echo no; fi", stdout: "ok\n" },
  { script: "if printf ok | grep -F absent; then echo yes; else echo no; fi", stdout: "no\n" },
  { script: "for x in a 'b c'; do echo \"$x\"; done", stdout: "a\nb c\n" },
  { script: 'x=go; while [ "$x" = go ]; do echo once; x=stop; done', stdout: "once\n" },
])("shell control flow in $script", async ({ script, stdout }) => {
  expectResult(await inSandbox(Memenv.runShell(script)), stdout);
});
