import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

test.each([
  ["empty input", "", ""],
  ["comments and newlines", "# start\necho one # note\necho two", "one\ntwo\n"],
  [
    "quoted and escaped words",
    "printf '<%s>\\n' 'a b' c\\ d \"\" 'a|b' '>'",
    "<a b>\n<c d>\n<>\n<a|b>\n<>>\n",
  ],
  ["variable expansion", "x='a b'; printf '<%s>\\n' \"$x\" '$x' $x", "<a b>\n<$x>\n<a>\n<b>\n"],
  ["command substitution", "x=$(printf 'hello\\n\\n'); echo \"($x)\"", "(hello)\n"],
  ["previous exit status", "printf hi | grep -F absent; echo $?", "1\n"],
  ["short circuit", "echo x | grep -F z && echo no || echo yes", "yes\n"],
  ["successful disjunction", "echo yes || echo no", "yes\n"],
  ["a pipeline with three stages", "printf 'a\\nb\\nc\\n' | tail -n 2 | head -n 1", "b\n"],
])("%s", async (_, script, stdout) => {
  expectResult(await inSandbox(Memenv.runShell(script)), stdout);
});

test("the current directory and shell variables are local to one invocation", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/work");
      expectResult(
        yield* Memenv.runShell('pwd; echo "$BUILD"; echo item > relative; cd /; pwd', {
          directory: "/work",
          environment: { BUILD: "build 42" },
        }),
        "/work\nbuild 42\n/\n",
      );
      expect(yield* FileSystemEnv.readFile("/work/relative")).toEqual(bytes("item\n"));
      expectResult(yield* Memenv.runShell('cd /work; x=ok; pwd; echo "$x"'), "/work\nok\n");
      expectResult(yield* Memenv.runShell('pwd; echo "$x$BUILD"'), "/\n\n");
    }),
  ));

test("unquoted globs expand in order and do not include dotfiles", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* Effect.forEach(
        ["b.log", "a.log", ".hidden.log", "c.txt"],
        (name) => fs.write("/" + name, bytes(name)),
        { discard: true },
      );

      expectResult(
        yield* Memenv.runShell("printf '%s\\n' *.log '*.log' *.missing"),
        "a.log\nb.log\n*.log\n*.missing\n",
      );
    }),
  ));

test("output redirection truncates, append preserves bytes, input reads the same file", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/a b", bytes("old content"));
      expectResult(yield* Memenv.runShell("printf new > '/a b'; echo tail >> '/a b'"), "");
      expectResult(yield* Memenv.runShell("cat < '/a b'"), "newtail\n");
      expect(yield* FileSystemEnv.readFile("/a b")).toEqual(bytes("newtail\n"));
    }),
  ));

test("redirection opens the target before grep reads its input", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/log", bytes("ERROR\n"));
      expectResult(yield* Memenv.runShell("grep ERROR /log > /log"), "", 1);
      expect(yield* FileSystemEnv.readFile("/log")).toHaveLength(0);
    }),
  ));

test("a failed redirection prevents execution and preserves the diagnostic", async () => {
  const result = await inSandbox(Memenv.runShell("echo hidden > /missing/out"));

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
  expect(result.stdout).toHaveLength(0);
  expect(text(result.stderr)).toContain("/missing/out");
});

test("stderr can be redirected independently from stdout", () =>
  inSandbox(
    Effect.gen(function* () {
      expectResult(yield* Memenv.runShell("grep ERROR /missing 2> /diagnostic"), "", 2);
      expect(text(yield* FileSystemEnv.readFile("/diagnostic"))).toContain("/missing");
    }),
  ));

test("pipeline status comes from the last command while stderr survives", async () => {
  const result = await inSandbox(Memenv.runShell("grep ERROR /missing | head -n 2"));

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
  expect(result.stdout).toHaveLength(0);
  expect(text(result.stderr)).toContain("/missing");
});

test("a missing command is a shell result with status 127", async () => {
  const result = await inSandbox(Memenv.runShell("no-such-command"));

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 127 });
  expect(text(result.stderr)).toContain("no-such-command");
});

test.each(["echo 'unterminated", "echo broken |", "echo $(echo 'broken)"])(
  "a syntax error in %s is reported through stderr and status 2",
  async (script) => {
    const result = await inSandbox(Memenv.runShell(script));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 2 });
    expect(result.stderr.length).toBeGreaterThan(0);
    expect(result.stdout).toHaveLength(0);
  },
);

test("sh is available for simple shell scripts in a new sandbox", async () => {
  const result = await inSandbox(Memenv.runShell("echo hello", { shell: "sh" }));

  expectResult(result, "hello\n");
});
