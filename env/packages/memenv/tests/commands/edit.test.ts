import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { cli } from "../cli.ts";
import { bytes, expectResult, text } from "../sandbox.ts";

cli((run) => {
  const expectFailure = (result: ProcessEnv.Result, operand: string) => {
    expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
    expect(result.stdout).toHaveLength(0);
    expect(text(result.stderr)).toContain(operand);
  };

  test("mkdir -p creates multiple relative paths and accepts existing parents", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        expectFailure(yield* ProcessEnv.run({ program: "mkdir", args: ["a/b"] }), "a/b");
        expect(yield* FileSystemEnv.exists("/a")).toBe(false);

        yield* fs.makeDirectory("/existing");
        expectFailure(yield* ProcessEnv.run({ program: "mkdir", args: ["existing"] }), "existing");
      }),
    ));

  test("mkdir rejects unknown options before creating any directories", () =>
    run(
      Effect.gen(function* () {
        const result = yield* ProcessEnv.run({ program: "mkdir", args: ["--invalid", "new"] });

        expect(yield* FileSystemEnv.exists("/new")).toBe(false);
        expect(result.exit).toMatchObject({ _tag: "Exited", code: 1 });
        expect(result.stderr.length).toBeGreaterThan(0);
      }),
    ));

  test("rm -f succeeds without operands", async () => {
    expectResult(await run(ProcessEnv.run({ program: "rm", args: ["-f"] })), "");
  });

  test("rm -f ignores absent paths and -- protects names starting with a dash", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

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
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/a/sub", { recursive: true });
        yield* fs.write("/a/sub/file", bytes("delete"));
        yield* fs.write("/ab", bytes("sibling"));
        expectResult(yield* ProcessEnv.run({ program: "rm", args: ["-r", "a"] }), "");
        expect(yield* FileSystemEnv.exists("/a")).toBe(false);
        expect(yield* FileSystemEnv.readFile("/ab")).toEqual(bytes("sibling"));
      }),
    ));

  test("cp -r merges a tree into an existing directory and preserves empty directories", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/src/sub/empty", { recursive: true });
        yield* fs.write("/src/sub/.config", bytes("new"));
        yield* fs.makeDirectory("/out/src", { recursive: true });
        yield* fs.write("/out/src/keep", bytes("old"));
        expectResult(yield* ProcessEnv.run({ program: "cp", args: ["-r", "src", "out"] }), "");
        expect(yield* fs.readDirectory("/out/src/sub/empty")).toEqual([]);
        expect(yield* FileSystemEnv.readFile("/out/src/sub/.config")).toEqual(bytes("new"));
        expect(yield* FileSystemEnv.readFile("/out/src/keep")).toEqual(bytes("old"));
        expect(yield* FileSystemEnv.readFile("/src/sub/.config")).toEqual(bytes("new"));
      }),
    ));

  test("cp -rn skips existing files but copies new siblings into the same subtree", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/src/sub", { recursive: true });
        yield* fs.write("/src/sub/old", bytes("conflict"));
        yield* fs.write("/src/sub/new", bytes("new"));
        yield* fs.makeDirectory("/out/src/sub", { recursive: true });
        yield* fs.write("/out/src/sub/old", bytes("old"));
        expectResult(yield* ProcessEnv.run({ program: "cp", args: ["-rn", "src", "out"] }), "");
        expect(yield* FileSystemEnv.readFile("/out/src/sub/old")).toEqual(bytes("old"));
        expect(yield* FileSystemEnv.readFile("/out/src/sub/new")).toEqual(bytes("new"));
        expect(yield* FileSystemEnv.readFile("/src/sub/old")).toEqual(bytes("conflict"));
      }),
    ));

  test("cp without a recursive flag refuses a directory without creating the target", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.makeDirectory("/src");
        expectFailure(yield* ProcessEnv.run({ program: "cp", args: ["src", "out"] }), "src");
        expect(yield* FileSystemEnv.exists("/out")).toBe(false);
      }),
    ));

  for (const program of ["cp", "mv"]) {
    test(program + " -n skips a conflicting target and continues with the next source", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.makeDirectory("/out");
          yield* fs.write("/out/a", bytes("old"));
          yield* fs.write("/a", bytes("new"));
          yield* fs.write("/b c", bytes("second"));
          expectResult(yield* ProcessEnv.run({ program, args: ["-n", "a", "b c", "out"] }), "");
          expect(yield* FileSystemEnv.readFile("/out/a")).toEqual(bytes("old"));
          expect(yield* FileSystemEnv.readFile("/a")).toEqual(bytes("new"));
          expect(yield* FileSystemEnv.readFile("/out/b c")).toEqual(bytes("second"));
          expect(yield* FileSystemEnv.exists("/b c")).toBe(program === "cp");
        }),
      ),
    );

    test(program + " -n transfers the file when the destination is absent", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/data", bytes("new"));
          expectResult(yield* ProcessEnv.run({ program, args: ["-n", "data", "dest"] }), "");
          expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("new"));
          expect(yield* FileSystemEnv.exists("/data")).toBe(program === "cp");
        }),
      ),
    );

    test(program + " -n preserves both files when the target already exists", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.makeDirectory("/out");
          yield* fs.write("/data", bytes("new"));
          yield* fs.write("/out/data", bytes("old"));
          expectResult(yield* ProcessEnv.run({ program, args: ["-n", "data", "out"] }), "");
          expect(yield* FileSystemEnv.readFile("/data")).toEqual(bytes("new"));
          expect(yield* FileSystemEnv.readFile("/out/data")).toEqual(bytes("old"));
        }),
      ),
    );

    test(program + " -f replaces the destination and treats -n after -- as a file", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/-n", bytes("new"));
          yield* fs.write("/dest", bytes("old"));
          expectResult(yield* ProcessEnv.run({ program, args: ["-f", "--", "-n", "dest"] }), "");
          expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("new"));
          expect(yield* FileSystemEnv.exists("/-n")).toBe(program === "cp");
        }),
      ),
    );

    test(program + " rejects an unknown option even when a file has the same name", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/--invalid", bytes("source"));
          yield* fs.write("/dest", bytes("keep"));

          const result = yield* ProcessEnv.run({ program, args: ["--invalid", "dest"] });

          expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("keep"));
          expect(yield* FileSystemEnv.readFile("/--invalid")).toEqual(bytes("source"));
          expectFailure(result, "--invalid");
        }),
      ),
    );

    test(program + " uses the source basename for a directory destination", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;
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
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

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
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/dest", bytes("keep"));
          expectFailure(yield* ProcessEnv.run({ program, args: ["missing", "dest"] }), "missing");
          expect(yield* FileSystemEnv.readFile("/dest")).toEqual(bytes("keep"));
        }),
      ),
    );

    test(program + " replaces an existing file and preserves the source only for a copy", () =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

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
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;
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
});
