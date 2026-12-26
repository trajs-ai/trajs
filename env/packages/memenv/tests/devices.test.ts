import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "./cli.ts";
import { expectResult } from "./sandbox.ts";

cli((run) => {
  test.each([
    {
      name: "a quiet search still distinguishes a match, a miss and a missing file",
      script: `echo ready > log
grep ready log >/dev/null && echo found
grep pending log >/dev/null
echo "$?"
grep ready missing 2>/dev/null`,
      stdout: "found\n1\n",
      code: 2,
    },
    {
      name: "discarding both streams preserves file writes and restores output afterwards",
      script: `{ echo saved > result; echo progress; echo warning >&2; } &>/dev/null
{ echo more; echo debug >&2; } &>>/dev/null
cat result`,
      stdout: "saved\n",
      code: 0,
    },
    {
      name: "reading /dev/null reaches EOF without consuming the surrounding pipe",
      script: `printf 'keep\\n' | {
  read -r line </dev/null || echo empty
  cat /dev/null /dev/stdin
}`,
      stdout: "empty\nkeep\n",
      code: 0,
    },
    {
      name: "a filter reads the remaining pipe after the shell consumes a header",
      script: `printf 'header\\nok\\nERROR first\\nERROR last\\n' | {
  read -r header </dev/stdin
  echo "[$header]"
  grep -F ERROR /dev/stdin | tail -n 1 /dev/stdin
}`,
      stdout: "[header]\nERROR last\n",
      code: 0,
    },
    {
      name: "a named stdin shares the pipe cursor with subsequent commands",
      script: `printf 'first\\nsecond\\nthird\\n' | {
  read -r first
  echo "$first"
  cat </dev/stdin
  cat /dev/stdin
}`,
      stdout: "first\nsecond\nthird\n",
      code: 0,
    },
    {
      name: "a zero line preview leaves the pipe available for a later preview",
      script: `printf 'first\\nsecond\\n' | {
  head -n 0 /dev/stdin && head -n 1 /dev/stdin
}`,
      stdout: "first\n",
      code: 0,
    },
    {
      name: "redirecting stderr to /dev/stdout captures the pipe before stdout changes",
      script: `{ echo payload; echo warning >&2; } 2>/dev/stdout >data | grep warning
cat data`,
      stdout: "warning\npayload\n",
      code: 0,
    },
    {
      name: "stderr follows stdout when stdout has already been redirected",
      script: `{ echo payload; echo warning >&2; } >data 2>>/dev/stdout
echo done
cat data`,
      stdout: "done\npayload\nwarning\n",
      code: 0,
    },
    {
      name: "a nested command writes to the current stdout inside command substitution",
      script: `value=$(sh -c 'echo ready >/dev/stdout')
echo "status=$value"`,
      stdout: "status=ready\n",
      code: 0,
    },
    {
      name: "a search with /dev/null as an extra input includes the filename",
      script: `echo ERROR > log
grep -nF ERROR /dev/null log`,
      stdout: "log:1:ERROR\n",
      code: 0,
    },
    {
      name: "copying /dev/null truncates an existing log without removing it",
      script: `echo stale > log
cp /dev/null log && test -f log && test ! -s log`,
      stdout: "",
      code: 0,
    },
    {
      name: "cp saves a pipe and can replay the file through the current stdout",
      script: `printf 'first\\nlast' | cp /dev/stdin report &&
cp report /dev/null &&
cp report /dev/stdout | tail -n 1`,
      stdout: "last",
      code: 0,
    },
    {
      name: "shell file tests recognize the devices without treating null as a regular file",
      script: `test -e /dev/null && [[ ! -s /dev/null && ! -f /dev/null ]]
echo "$?"
[[ -e /dev/stdin && -e /dev/stdout ]]`,
      stdout: "0\n",
      code: 0,
    },
  ])("$name", async ({ script, stdout, code }) => {
    expectResult(await run(Memenv.runShell(script)), stdout, code);
  });

  test("wc counts bytes from named streams without looking up file sizes", async () => {
    expectResult(
      await run(Memenv.runShell("printf '中' | wc -c /dev/stdin; wc -c /dev/null")),
      "3 /dev/stdin\n0 /dev/null\n",
    );
  });

  test("device redirects stream binary data without creating files in the sandbox", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const data = Uint8Array.from({ length: 1024 * 1024 + 1 }, (_, index) => index % 256);

        yield* fs.write("/input", data);
        expectResult(yield* Memenv.runShell("cat input | cat /dev/stdin >>/dev/null"), "");

        const result = yield* Memenv.runShell("cat input | cat </dev/stdin >/dev/stdout | cat");

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
        expect(result.stderr).toHaveLength(0);
        expect(Buffer.compare(result.stdout, data)).toBe(0);
        expect(yield* FileSystemEnv.exists("/dev")).toBe(false);
      }),
    ));
});
