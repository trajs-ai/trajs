import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

test.each([
  { args: ["-n", "error"], stdout: "2:error a.b\n4:error axb\n", code: 0 },
  { args: ["-Fi", "A.B"], stdout: "error a.b\n", code: 0 },
  { args: ["-o", "id=[0-9]+"], stdout: "id=1\nid=20\n", code: 0 },
  { args: ["-c", "id="], stdout: "1\n", code: 0 },
  { args: ["-q", "error"], stdout: "", code: 0 },
  { args: ["missing"], stdout: "", code: 1 },
])("rg searches a single named file with $args", ({ args, stdout, code }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/log", bytes("ok\nerror a.b\nid=1 id=20\nerror axb\n"));
      expectResult(yield* ProcessEnv.run({ program: "rg", args: [...args, "log"] }), stdout, code);
    }),
  ),
);

test.each([
  { args: ["-l", "hit"], files: ["logs/a.txt", "logs/sub/b.log"] },
  { args: ["-l", "-g", "*.log", "hit"], files: ["logs/sub/b.log"] },
  { args: ["-l", "--hidden", "hit"], files: ["logs/.hidden", "logs/a.txt", "logs/sub/b.log"] },
  { args: ["--files"], files: ["logs/a.txt", "logs/other", "logs/sub/b.log"] },
])("rg recursively selects paths with $args", ({ args, files }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/logs/sub", { recursive: true });

      for (const path of [
        "/logs/a.txt",
        "/logs/sub/b.log",
        "/logs/.hidden",
        "/logs/skip",
        "/outside",
      ]) {
        yield* fs.write(path, bytes("hit\n"));
      }

      yield* fs.write("/logs/.ignore", bytes("skip\n"));
      yield* fs.write("/logs/other", bytes("miss\n"));

      const result = yield* ProcessEnv.run({ program: "rg", args: [...args, "logs"] });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout).trimEnd().split("\n").toSorted()).toEqual(files);
    }),
  ),
);

test("rg reports an invalid regular expression as an error, distinct from no matches", async () => {
  const result = await inSandbox(ProcessEnv.run({ program: "rg", args: ["[", "-"] }));

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 2 });
  expect(result.stdout).toHaveLength(0);
  expect(result.stderr.length).toBeGreaterThan(0);
});
