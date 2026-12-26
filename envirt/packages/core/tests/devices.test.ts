import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Bash } from "#/index.ts";

import { expectResult, inSandbox as run } from "./sandbox.ts";

test.each([
  {
    name: "discarding both streams preserves file writes and restores output afterwards",
    script: `{ echo saved > result; echo progress; echo warning >&2; } &>/dev/null
{ echo more; echo debug >&2; } &>>/dev/null
copy < result`,
    stdout: "saved\n",
    code: 0,
  },
  {
    name: "reading /dev/null reaches EOF without consuming the surrounding pipe",
    script: `printf 'keep\\n' | {
  read -r line </dev/null || echo empty
  copy </dev/null; copy </dev/stdin
}`,
    stdout: "empty\nkeep\n",
    code: 0,
  },
  {
    name: "a named stdin shares the pipe cursor with subsequent commands",
    script: `printf 'first\\nsecond\\nthird\\n' | {
  read -r first
  echo "$first"
  copy </dev/stdin
  copy </dev/stdin
}`,
    stdout: "first\nsecond\nthird\n",
    code: 0,
  },
  {
    name: "redirecting stderr to /dev/stdout captures the pipe before stdout changes",
    script: `{ echo payload; echo warning >&2; } 2>/dev/stdout >data | copy
copy < data`,
    stdout: "warning\npayload\n",
    code: 0,
  },
  {
    name: "stderr follows stdout when stdout has already been redirected",
    script: `{ echo payload; echo warning >&2; } >data 2>>/dev/stdout
echo done
copy < data`,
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
    name: "shell file tests recognize the devices without treating null as a regular file",
    script: `test -e /dev/null && [[ ! -s /dev/null && ! -f /dev/null ]]
echo "$?"
[[ -e /dev/stdin && -e /dev/stdout ]]`,
    stdout: "0\n",
    code: 0,
  },
])("$name", async ({ script, stdout, code }) => {
  expectResult(await run(Bash.runShell(script)), stdout, code);
});

test("device redirects stream binary data without creating files in the sandbox", () =>
  run(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const data = Uint8Array.from({ length: 1024 * 1024 + 1 }, (_, index) => index % 256);

      yield* fs.write("/input", data);
      expectResult(yield* Bash.runShell("copy < input | copy </dev/stdin >>/dev/null"), "");

      const result = yield* Bash.runShell("copy < input | copy </dev/stdin >/dev/stdout | copy");

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(Buffer.compare(result.stdout, data)).toBe(0);
      expect(yield* FileSystemEnv.exists("/dev")).toBe(false);
    }),
  ));
