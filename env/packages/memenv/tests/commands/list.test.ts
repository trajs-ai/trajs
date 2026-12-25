import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

const directory = "/work";

const setup = Effect.gen(function* () {
  const fs = yield* FileSystemEnv.FileSystem;

  yield* fs.makeDirectory("/work/sub/empty", { recursive: true });
  yield* fs.write("/work/sub/b.log", bytes("中"));
  yield* fs.write("/work/a.log", bytes("ab"));
  yield* fs.write("/work/.hidden", bytes("x"));
  yield* fs.write("/workspace", bytes("outside"));
});

test.each([
  { args: [], stdout: "a.log\nsub\n" },
  { args: ["-a1"], stdout: ".\n..\n.hidden\na.log\nsub\n" },
  { args: ["-A"], stdout: ".hidden\na.log\nsub\n" },
  { args: ["-d", "sub"], stdout: "sub\n" },
  { args: ["sub"], stdout: "b.log\nempty\n" },
  { args: ["sub/empty"], stdout: "" },
  { args: ["sub/b.log", ".hidden"], stdout: ".hidden\nsub/b.log\n" },
])("ls lists immediate entries or explicit files for $args", ({ args, stdout }) =>
  inSandbox(
    Effect.gen(function* () {
      yield* setup;
      expectResult(yield* ProcessEnv.run({ program: "ls", directory, args }), stdout);
    }),
  ),
);

test("ls -l includes the file size in bytes alongside its name", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/log", bytes("中".repeat(137)));

      const result = yield* ProcessEnv.run({ program: "ls", args: ["-l", "log"] });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout).trim().split(/\s+/)).toContain("411");
      expect(text(result.stdout)).toMatch(/\slog\n$/);
    }),
  ));

const expectPaths = (result: ProcessEnv.Result, paths: ReadonlyArray<string>) => {
  expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
  expect(result.stderr).toHaveLength(0);

  const output = text(result.stdout);

  expect(output ? output.trimEnd().split("\n").toSorted() : []).toEqual(paths.toSorted());
};

test.each([
  { args: ["."], paths: [".", "./.hidden", "./a.log", "./sub", "./sub/b.log", "./sub/empty"] },
  { args: [".", "-type", "d"], paths: [".", "./sub", "./sub/empty"] },
  { args: [".", "-name", "?.log", "-type", "f"], paths: ["./a.log", "./sub/b.log"] },
  { args: [".", "-type", "f", "-size", "+2c"], paths: ["./sub/b.log"] },
  { args: [".", "-type", "f", "-size", "2c"], paths: ["./a.log"] },
  { args: [".", "-maxdepth", "1", "-type", "f"], paths: ["./a.log", "./.hidden"] },
  { args: [".", "-name", "*", "-type", "f"], paths: ["./a.log", "./.hidden", "./sub/b.log"] },
  { args: ["sub", "-type", "f"], paths: ["sub/b.log"] },
  { args: ["a.log"], paths: ["a.log"] },
  { args: [".", "-name", "*.missing"], paths: [] },
])("find selects exactly the requested paths for $args", ({ args, paths }) =>
  inSandbox(
    Effect.gen(function* () {
      yield* setup;
      expectPaths(yield* ProcessEnv.run({ program: "find", directory, args }), paths);
    }),
  ),
);

test("find emits every file once across a large directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;
      const paths = Array.from({ length: 260 }, (_, i) => "./item-" + String(i).padStart(3, "0"));

      yield* Effect.forEach(paths.toReversed(), (path) => fs.write(path, bytes("")), {
        discard: true,
      });
      expectPaths(yield* ProcessEnv.run({ program: "find", args: [".", "-type", "f"] }), paths);
    }),
  ));

test("du -bc reports byte sizes for files in operand order followed by their total", () =>
  inSandbox(
    Effect.gen(function* () {
      yield* setup;

      const result = yield* ProcessEnv.run({
        program: "du",
        directory,
        args: ["-bc", "sub/b.log", "a.log"],
      });

      expectResult(result, "3\tsub/b.log\n2\ta.log\n5\ttotal\n");
    }),
  ));

test("du -sh uses a human-readable size and a single summary for a directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/tree/sub", { recursive: true });
      yield* fs.write("/tree/sub/data", bytes("x".repeat(64 * 1024)));

      const result = yield* ProcessEnv.run({ program: "du", args: ["-sh", "tree"] });

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stderr).toHaveLength(0);
      expect(text(result.stdout)).toMatch(/^\d+(\.\d+)?K\ttree\n$/);
    }),
  ));

test("du -sb counts changes in nested and hidden files but excludes sibling paths", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      const usage = ProcessEnv.run({ program: "du", args: ["-sb", "work"] }).pipe(
        Effect.map((result) => {
          expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
          expect(result.stderr).toHaveLength(0);
          expect(text(result.stdout)).toMatch(/^\d+\twork\n$/);

          return Number.parseInt(text(result.stdout), 10);
        }),
      );

      yield* setup;

      const before = yield* usage;

      yield* fs.write("/work/.hidden", bytes("xxxx"));
      yield* fs.write("/work/sub/b.log", bytes("中文"));
      yield* fs.write("/workspace", bytes("outside the tree"));

      expect((yield* usage) - before).toBe(6);
    }),
  ));
