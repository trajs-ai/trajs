import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "../cli.ts";
import { bytes, expectResult, text } from "../sandbox.ts";

cli((run) => {
  const counts = (result: ProcessEnv.Result) => {
    expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
    expect(result.stderr).toHaveLength(0);

    return text(result.stdout)
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).join(" "));
  };

  test.each([
    { input: "", expected: "0 0 0" },
    { input: " \t\n\n", expected: "2 0 4" },
    { input: "a\t中 b\nlast", expected: "1 4 12" },
    { input: "one\r\ntwo\n", expected: "2 2 9" },
  ])(
    "wc counts newlines, words and bytes for '$input' from a file or stdin",
    ({ input, expected }) =>
      run(
        Effect.gen(function* () {
          const fs = yield* FileSystemEnv.FileSystemEnv;

          yield* fs.write("/data", bytes(input));
          expect(counts(yield* ProcessEnv.run({ program: "wc", args: ["data"] }))).toEqual([
            expected + " data",
          ]);
          expect(counts(yield* Memenv.runShell("wc < data"))).toEqual([expected]);
        }),
      ),
  );

  test("wc orders columns independently of option order and counts appended bytes", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/data", bytes("a"));
        expect(counts(yield* Memenv.runShell("printf 'b\\n中' >> data && wc -c -l data"))).toEqual([
          "1 6 data",
        ]);
        expect(counts(yield* Memenv.runShell("cat data | wc -cwl"))).toEqual(["1 2 6"]);
      }),
    ));

  test("wc handles a UTF-8 separator split across reads and a word spanning multiple reads", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const input = "x".repeat(65535) + "\u3000" + "y".repeat(150000);

        yield* fs.write("/long", bytes(input));
        expect(counts(yield* Memenv.runShell("wc -w long"))).toEqual(["2 long"]);
        expect(counts(yield* Memenv.runShell("cat long | wc -w"))).toEqual(["2"]);
      }),
    ));

  test("wc -m counts characters separately from bytes, including an unterminated line", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/utf8", bytes("中\na"));
        expect(counts(yield* Memenv.runShell("wc -cm < utf8"))).toEqual(["3 5"]);
      }),
    ));

  test("wc prints a total after multiple input files", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a", bytes("ab"));
        yield* fs.write("/b", bytes("中\n"));
        expect(counts(yield* Memenv.runShell("wc -lc b a"))).toEqual([
          "1 4 b",
          "0 2 a",
          "1 6 total",
        ]);
      }),
    ));
  test("wc aligns multiple columns on a pipe and leaves a single column unpadded", async () => {
    expectResult(
      await run(Memenv.runShell("printf abc | wc; printf abc | wc -c")),
      "      0       1       3\n3\n",
    );
  });
});
