import { join } from "node:path";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli, Root } from "./cli.ts";
import { bytes, expectResult, text } from "./sandbox.ts";

cli((run) => {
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
    expectResult(await run(Memenv.runShell(script)), stdout);
  });

  test("the current directory and shell variables are local to one invocation", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        const root = yield* Root;
        yield* fs.makeDirectory("/work");
        expectResult(
          yield* Memenv.runShell('pwd; echo "$BUILD"; echo item > relative; cd ..; pwd', {
            directory: "/work",
            environment: { BUILD: "build 42" },
          }),
          join(root, "work") + "\nbuild 42\n" + root + "\n",
        );
        expect(yield* FileSystemEnv.readFile("/work/relative")).toEqual(bytes("item\n"));
        expectResult(
          yield* Memenv.runShell('cd work; x=ok; pwd; echo "$x"'),
          join(root, "work") + "\nok\n",
        );
        expectResult(yield* Memenv.runShell('pwd; echo "$x$BUILD"'), root + "\n\n");
      }),
    ));

  test("unquoted globs expand in order and do not include dotfiles", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a b", bytes("old content"));
        expectResult(yield* Memenv.runShell("printf new > 'a b'; echo tail >> 'a b'"), "");
        expectResult(yield* Memenv.runShell("cat < 'a b'"), "newtail\n");
        expect(yield* FileSystemEnv.readFile("/a b")).toEqual(bytes("newtail\n"));
      }),
    ));

  test("redirection opens the target before grep reads its input", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/log", bytes("ERROR\n"));
        expectResult(yield* Memenv.runShell("grep -q ERROR log > log"), "", 1);
        expect(yield* FileSystemEnv.readFile("/log")).toHaveLength(0);
      }),
    ));

  test("grep diagnoses using its output file as input", () =>
    run(
      Effect.gen(function* () {
        const result = yield* Memenv.runShell("echo ERROR > log; grep ERROR log > log");

        expect(result.exit).toMatchObject({ code: 2 });
        expect(text(result.stderr)).toContain("log");
        expect(result.stdout).toHaveLength(0);
        expect(yield* FileSystemEnv.readFile("/log")).toHaveLength(0);
      }),
    ));

  test("a failed redirection prevents execution and preserves the diagnostic", async () => {
    const result = await run(Memenv.runShell("echo hidden > missing/out"));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
    expect(result.stdout).toHaveLength(0);
    expect(text(result.stderr)).toContain("missing/out");
  });

  test("stderr can be redirected independently from stdout", () =>
    run(
      Effect.gen(function* () {
        expectResult(yield* Memenv.runShell("grep ERROR missing 2> diagnostic"), "", 2);
        expect(text(yield* FileSystemEnv.readFile("/diagnostic"))).toContain("missing");
      }),
    ));

  test("pipeline status comes from the last command while stderr survives", async () => {
    const result = await run(Memenv.runShell("grep ERROR missing | head -n 2"));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
    expect(result.stdout).toHaveLength(0);
    expect(text(result.stderr)).toContain("missing");
  });

  test("a missing command is a shell result with status 127", async () => {
    const result = await run(Memenv.runShell("no-such-command"));

    expect(result.exit).toMatchObject({ _tag: "Exited", code: 127 });
    expect(text(result.stderr)).toContain("no-such-command");
  });

  test.each(["echo 'unterminated", "echo broken |", "echo $(echo 'broken)"])(
    "a syntax error in %s is reported through stderr and status 2",
    async (script) => {
      const result = await run(Memenv.runShell(script));

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 2 });
      expect(result.stderr.length).toBeGreaterThan(0);
      expect(result.stdout).toHaveLength(0);
    },
  );

  test("sh is available for simple shell scripts in a new sandbox", async () => {
    const result = await run(Memenv.runShell("echo hello", { shell: "sh" }));

    expectResult(result, "hello\n");
  });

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
    expectResult(await run(Memenv.runShell(script)), stdout, code);
  });

  test.each([
    ["line continuation and adjacent quotes", "echo a\\\nb'c'\"d\"", "abcd\n"],
    ["ANSI-C and locale strings", "x=ok; echo $'a\\tb' $\"$x\"", "a\tb ok\n"],
    [
      "backticks and empty defaults",
      "x=; echo `echo a` ${x:-b} ${x+c} ${y-d} ${x:+absent}",
      "a b c d\n",
    ],
    [
      "special parameters",
      "bash -c 'echo \"$0:$#:${#*}:${#@}:$1:$*\"' test one two",
      "test:2:2:2:one:one two\n",
    ],
    [
      "integer bases and overflow",
      "echo $((0x10+010)) $((9223372036854775807+1))",
      "24 -9223372036854775808\n",
    ],
    [
      "arithmetic operators",
      "x=2; ((x+=3)); echo $((x**2)) $((x > 2 ? x << 1 : 0)) $((~0)) $((7%3))",
      "25 10 -1 1\n",
    ],
    ["descending range", "echo {3..1}", "3 2 1\n"],
    ["stderr pipeline and negation", "! false && { echo warn >&2; } |& cat", "warn\n"],
    [
      "case fallthrough and retest",
      "case foo in f*) echo a ;& x) echo b ;;& foo) echo c ;; esac",
      "a\nb\nc\n",
    ],
    [
      "recursive function",
      'function f { echo "$1"; if (( $1 > 0 )); then f $(($1-1)); fi; }; f 2',
      "2\n1\n0\n",
    ],
    [
      "multiple conditions",
      "v=x; [[ -v v && ( $v == x* || -z $v ) && a < b && 3 -gt 2 ]] && echo yes",
      "yes\n",
    ],
    [
      "read names and REPLY",
      "read a b <<< 'one two three'; read <<< four; echo \"$a:$b:$REPLY\"",
      "one:two three:four\n",
    ],
    [
      "here documents",
      "x=hi; cat <<END\n$x $(echo there)\nEND\ncat <<-'END'\n\t$x\nEND",
      "hi there\n$x\n",
    ],
    ["descriptor duplication", "{ echo a; echo b 1>&2; } >| out 2>&1; cat out", "a\nb\n"],
    ["export append", "export X=one; export X+=two; bash -c 'echo $X'", "onetwo\n"],
    [
      "exit and return truncation",
      "f() { return 258; }; f; echo $?; (exit 259); echo $?",
      "2\n3\n",
    ],
  ])("%s", async (_, script, stdout) => {
    expectResult(await run(Memenv.runShell(script)), stdout);
  });
});
