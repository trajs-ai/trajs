import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { bytes, expectResult, inSandbox, text } from "../sandbox.ts";

const expectFailure = (result: ProcessEnv.Result, operand: string) => {
  expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
  expect(result.stdout).toHaveLength(0);
  expect(text(result.stderr)).toContain(operand);
};

test("mkdir -p creates multiple relative paths and accepts existing parents", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;
      const directory = "/work";

      yield* fs.makeDirectory(directory);

      const command = { program: "mkdir", directory, args: ["-p", "a/b", "a/c d"] };

      expectResult(yield* ProcessEnv.run(command), "");
      expectResult(yield* ProcessEnv.run(command), "");
      expect(yield* fs.readDirectory("/work/a")).toEqual([
        { name: "b", type: "directory" },
        { name: "c d", type: "directory" },
      ]);
    }),
  ));

test("mkdir without -p refuses a missing parent and an existing directory", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      expectFailure(yield* ProcessEnv.run({ program: "mkdir", args: ["a/b"] }), "a/b");
      expect(yield* FileSystemEnv.exists("/a")).toBe(false);

      yield* fs.makeDirectory("/existing");
      expectFailure(yield* ProcessEnv.run({ program: "mkdir", args: ["existing"] }), "existing");
    }),
  ));

test("mkdir rejects unknown options before creating any directories", () =>
  inSandbox(
    Effect.gen(function* () {
      const result = yield* ProcessEnv.run({ program: "mkdir", args: ["--invalid", "new"] });

      expect(yield* FileSystemEnv.exists("/new")).toBe(false);
      expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
      expect(result.stderr.length).toBeGreaterThan(0);
    }),
  ));

test("rm -f succeeds without operands", async () => {
  expectResult(await inSandbox(ProcessEnv.run({ program: "rm", args: ["-f"] })), "");
});

test("rm -f ignores absent paths and -- protects names starting with a dash", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/-r", bytes("literal"));
      yield* fs.write("/note", bytes("data"));
      expectResult(
        yield* ProcessEnv.run({ program: "rm", args: ["-f", "--", "-r", "absent", "note"] }),
        "",
      );
      expect(yield* fs.readDirectory("/")).toEqual([]);
    }),
  ));

test.each([
  { flag: "-i", reason: "confirmation receives EOF", code: 0 },
  { flag: "--invalid", reason: "option parsing fails", code: 1 },
])("rm $flag must leave the file intact when $reason", ({ flag, code }) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.write("/note", bytes("keep"));

      const result = yield* ProcessEnv.run({ program: "rm", args: [flag, "note"] });

      expect(yield* FileSystemEnv.exists("/note")).toBe(true);
      expect(yield* FileSystemEnv.readFile("/note")).toEqual(bytes("keep"));
      expect(result.exit).toMatchObject({ _tag: "Exited", code });
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr.length).toBeGreaterThan(0);
    }),
  ),
);

test.each(["empty", "nonempty"])("rm -f protects a directory (%s) without -r", (name) =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/dir");

      if (name === "nonempty") yield* fs.write("/dir/file", bytes("keep"));

      const result = yield* ProcessEnv.run({ program: "rm", args: ["-f", "dir"] });

      expect(yield* FileSystemEnv.exists("/dir")).toBe(true);

      if (name === "nonempty")
        expect(yield* FileSystemEnv.readFile("/dir/file")).toEqual(bytes("keep"));
      expectFailure(result, "dir");
    }),
  ),
);

test("rm -r removes only the requested tree", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystem;

      yield* fs.makeDirectory("/a/sub", { recursive: true });
      yield* fs.write("/a/sub/file", bytes("delete"));
      yield* fs.write("/ab", bytes("sibling"));
      expectResult(yield* ProcessEnv.run({ program: "rm", args: ["-r", "a"] }), "");
      expect(yield* FileSystemEnv.exists("/a")).toBe(false);
      expect(yield* FileSystemEnv.readFile("/ab")).toEqual(bytes("sibling"));
    }),
  ));

for (const program of ["cp", "mv"]) {
  test(program + " uses the source basename for a directory destination", () =>
    inSandbox(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystem;
        const data = Uint8Array.of(255, 0, 10, 128);

        yield* fs.makeDirectory("/work/out", { recursive: true });
        yield* fs.write("/work/a b", data);
        expectResult(
          yield* ProcessEnv.run({ program, directory: "/work", args: ["a b", "out"] }),
          "",
        );
        expect(yield* FileSystemEnv.readFile("/work/out/a b")).toEqual(data);
        expect(yield* FileSystemEnv.exists("/work/a b")).toBe(program === "cp");
      }),
    ),
  );

  test(program + " rejects aliases of the same file without changing it", () =>
    inSandbox(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystem;

        yield* fs.write("/original", bytes("keep"));
        expectFailure(
          yield* ProcessEnv.run({ program, args: ["./original", "original"] }),
          "original",
        );
        expect(yield* FileSystemEnv.readFile("/original")).toEqual(bytes("keep"));
      }),
    ),
  );

  test(program + " leaves the destination intact if the source is missing", () =>
    inSandbox(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystem;

        yield* fs.write("/dest", bytes("keep"));
        expectFailure(yield* ProcessEnv.run({ program, args: ["missing", "dest"] }), "missing");
        expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("keep"));
      }),
    ),
  );

  test(program + " replaces an existing file and preserves the source only for a copy", () =>
    inSandbox(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystem;

        yield* fs.write("/src", bytes("new"));
        yield* fs.write("/dest", bytes("old long content"));
        expectResult(yield* ProcessEnv.run({ program, args: ["src", "dest"] }), "");
        expect(yield* FileSystemEnv.exists("/src")).toBe(program === "cp");
        yield* fs.write("/src", bytes("changed"));
        expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("new"));
      }),
    ),
  );

  test(program + " transfers a directory tree without touching similarly named siblings", () =>
    inSandbox(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystem;
        const args = program === "cp" ? ["-R", "a", "new"] : ["a", "new"];

        yield* fs.makeDirectory("/a/sub", { recursive: true });
        yield* fs.write("/a/sub/data", bytes("data"));
        yield* fs.write("/ab", bytes("other"));
        expectResult(yield* ProcessEnv.run({ program, args }), "");
        expect(yield* FileSystemEnv.exists("/a/sub/data")).toBe(program === "cp");
        expect(yield* FileSystemEnv.readFile("/new/sub/data")).toEqual(bytes("data"));
        expect(yield* FileSystemEnv.readFile("/ab")).toEqual(bytes("other"));
      }),
    ),
  );
}
