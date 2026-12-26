import { readFileSync } from "node:fs";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";
import { standard } from "#/internal/commands/standard.ts";

import { cli, Root } from "../cli.ts";
import { bytes, text } from "../sandbox.ts";

const data = "b:2\na:1\na:1\n";

const examples = [
  ["basename dir/log.txt .txt", "log\n"],
  ["dirname dir/log.txt", "dir\n"],
  ["pwd", undefined],
  ["ls -1 -a", ".\n..\n.hidden\ndata\ndir\n"],
  ["ls -A", ".hidden\ndata\ndir\n"],
  ["ls -d dir", "dir\n"],
  ["ls -R dir", "dir:\nlog\n"],
  ["ls -l data", /^-.*\s12\s.* data\n$/],
  ["find dir -maxdepth 1 -type f -name 'l*' -size +2c", "dir/log\n"],
  ["cat -n data", "     1\tb:2\n     2\ta:1\n     3\ta:1\n"],
  ["head -q -n 1 data dir/log", "b:2\nok\n"],
  ["head -c 3 data", "b:2"],
  ["tail -q -n 1 data dir/log", "a:1\nok\n"],
  ["tail -c +9 data", "a:1\n"],
  ["wc -l -w -m -c data", /^\s*3\s+3\s+12\s+12 data\n$/],
  ["grep -F -i -n -x -m 1 A:1 data", "2:a:1\n"],
  ["grep -E -o '[0-9]+' data", "2\n1\n1\n"],
  ["grep -v -c a data", "1\n"],
  ["grep -r -l ok dir", "dir/log\n"],
  ["grep -R -q ok dir", ""],
  ["grep -A 1 -B 1 b data", "b:2\na:1\n"],
  ["grep -C 1 a data", data],
  ["cut -d : -s -f 2 data", "2\n1\n1\n"],
  ["cut -c 1 data", "b\na\na\n"],
  ["sort -n -r -u -t : -k 2,2 data", "b:2\na:1\n"],
  ["sort -s -o result data && cat result", "a:1\na:1\nb:2\n"],
  ["uniq -c -d data", /^\s*2 a:1\n$/],
  ["uniq -i -u data", "b:2\n"],
  ["tr -d -s '[:digit:]' ':' < data", "b:\na:\na:\n"],
  ["echo -n -e 'a\\tb'", "a\tb"],
  ["echo -E 'a\\tb'", "a\\tb\n"],
  ["printf '%s=%04d%%\\n' count 3", "count=0003%\n"],
  ["mkdir -p out/sub && test -d out/sub", ""],
  ["rm -f -r dir && test ! -e dir", ""],
  ["rm -R dir && test ! -e dir", ""],
  ["rm -i data 2>/dev/null && cat data", data],
  ["cp -r -n dir out && cat out/log", "ok\n"],
  ["cp -R -f dir out && cat out/log", "ok\n"],
  ["mv -n data dir/log && cat data", data],
  ["mv -f data dir/log && cat dir/log", data],
] as const;

test("the README lists exactly the registered commands and exercised options", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const table = readme.split("## Standard commands\n")[1].split("\n## ")[0];
  const documented = new Map<string, Array<string>>();

  for (const row of table.split("\n")) {
    if (!row.startsWith("| `")) continue;

    const [, name, options, limits] = row.split("|").map((cell) => cell.trim().replaceAll("`", ""));

    expect(documented.has(name)).toBe(false);
    expect(limits).toBeTruthy();
    documented.set(name, options === "—" ? [] : options.split(" ").toSorted());
  }

  const exercised = new Map<string, Set<string>>();

  for (const [script] of examples) {
    const [name, ...args] = script.split(" && ")[0].split(" ");
    const options = exercised.get(name) ?? new Set<string>();

    for (const arg of args) {
      if (arg.startsWith("-")) options.add(arg);
    }

    exercised.set(name, options);
  }

  expect(Array.from(documented.keys()).toSorted()).toEqual(
    standard.map(({ name }) => name).toSorted(),
  );
  expect(documented).toEqual(
    new Map(Array.from(exercised, ([name, options]) => [name, Array.from(options).toSorted()])),
  );
});

cli((run) => {
  test.each(examples)("documented usage of %s", (script, expected) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/dir");
        yield* fs.write("/dir/log", bytes("ok\n"));
        yield* fs.write("/.hidden", bytes(""));
        yield* fs.write("/data", bytes(data));

        const result = yield* Memenv.runShell(script);

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(text(result.stderr)).toBe("");

        if (expected instanceof RegExp) expect(text(result.stdout)).toMatch(expected);
        else expect(text(result.stdout)).toBe(expected ?? (yield* Root) + "\n");
      }),
    ),
  );
});
