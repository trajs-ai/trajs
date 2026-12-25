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

// Expected output and exit codes verified with GNU Bash 5.3.20.
test.each([
  {
    name: "expands arguments before opening the output file",
    script: `echo old > data
echo "$(cat data)-new" > data
cat data`,
    stdout: "old-new\n",
    code: 0,
  },
  {
    name: "an expansion error leaves the redirection target intact",
    script: `echo saved > data
(echo "$((1/0))" > data) 2>err
echo "$?"
cat data
test -s err`,
    stdout: "1\nsaved\n",
    code: 0,
  },
  {
    name: "assignment-only redirection uses the newly assigned target",
    script: `echo before > data
file=data saved=$(cat data) > "$file"
echo "$saved"
test ! -s data`,
    stdout: "before\n",
    code: 0,
  },
  {
    name: "a temporary assignment affects the command but not the redirection target",
    script: `file=out
file=inner bash -c 'echo "$file"' > "$file"
cat out
echo "$file"`,
    stdout: "inner\nout\n",
    code: 0,
  },
  {
    name: "a pipeline waits for work that does not write to the pipe",
    script: `{
  for i in {1..1000}; do :; done
  echo done > marker
} | true
cat marker`,
    stdout: "done\n",
    code: 0,
  },
  {
    name: "a function can only break its own loops",
    script: `f() {
  for inner in x; do break 2; done
  echo "$1"
}
for outer in a b; do f "$outer"; done`,
    stdout: "a\nb\n",
    code: 0,
  },
  {
    name: "a function restores positional arguments after a nested return",
    script: `inner() { return 7; }
outer() {
  inner changed
  echo "$?:$#"
  for arg in "$@"; do echo "<$arg>"; done
}
outer 'a b' '' c`,
    stdout: "7:3\n<a b>\n<>\n<c>\n",
    code: 0,
  },
  {
    name: "continue 2 advances the outer arithmetic loop",
    script: `for ((i=0; i<3; i++)); do
  for j in a b; do
    if ((i == 1)); then continue 2; fi
    echo "$i$j"
  done
done`,
    stdout: "0a\n0b\n2a\n2b\n",
    code: 0,
  },
  {
    name: "a loop reads raw lines including an unterminated last line",
    script: `printf '  a  \\nb\\\\c\\nlast' | while IFS= read -r line || [[ -n "$line" ]]; do
  echo "<$line>"
done`,
    stdout: "<  a  >\n<b\\c>\n<last>\n",
    code: 0,
  },
  {
    name: "a quoted wildcard stays literal in a default pattern",
    script: `case abc in
  \${missing:-"*"}) echo literal ;;
  a?c) echo match ;;
esac
[[ abc == \${missing:-"*"} ]]`,
    stdout: "match\n",
    code: 1,
  },
  {
    name: "only unquoted parts of a default word are split",
    script: `for word in \${missing:-one two" three"}; do echo "<$word>"; done`,
    stdout: "<one>\n<two three>\n",
    code: 0,
  },
  {
    name: "elif sees the failed condition status and skips the other branches",
    script: `if false; then
  echo wrong
elif [ "$?" -eq 1 ]; then
  echo selected
  false
else
  echo wrong
fi`,
    stdout: "selected\n",
    code: 1,
  },
  {
    name: "until returns the status of the last body command",
    script: `n=0
until ((n == 2)); do
  echo "$n"
  ((n++))
  false
done`,
    stdout: "0\n1\n",
    code: 1,
  },
  {
    name: "exit in a subshell stops its loop without exiting the parent",
    script: `x=outer
(for i in a b; do x=inner; exit 9; done; echo wrong)
echo "$?:$x"`,
    stdout: "9:outer\n",
    code: 0,
  },
  {
    name: "read leaves the rest of the input available to the next command",
    script: `printf 'header\\nbody\\n' | { read -r header; echo "[$header]"; cat; }`,
    stdout: "[header]\nbody\n",
    code: 0,
  },
])("$name", async ({ script, stdout, code }) => {
  expectResult(await inSandbox(Memenv.runShell(script)), stdout, code);
});
