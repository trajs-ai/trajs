import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { cli } from "./cli.ts";
import { bytes, expectResult, text } from "./sandbox.ts";

cli((run) => {
  const log = "INFO ready\nERROR disk\nwarn a.b\nwarn axb\nerror api\nERROR job42\n";

  test.each([
    ["-nF ERROR", "2:ERROR disk\n6:ERROR job42\n", 0],
    ["-i error", "ERROR disk\nerror api\nERROR job42\n", 0],
    ["-F a.b", "warn a.b\n", 0],
    ["-vF ERROR", "INFO ready\nwarn a.b\nwarn axb\nerror api\n", 0],
    ["-E '^ERROR job[0-9]+$'", "ERROR job42\n", 0],
    ["-c ERROR", "2\n", 0],
    ["-c missing", "0\n", 1],
    ["-F missing", "", 1],
  ] as const)("grep %s agrees for a file, input redirection and a pipe", (flags, stdout, code) =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/build.log", bytes(log));

        const file = yield* Memenv.runShell("grep " + flags + " build.log");

        expectResult(file, stdout, code);
        expect(yield* Memenv.runShell("grep " + flags + " < build.log")).toEqual(file);
        expect(yield* Memenv.runShell("cat build.log | grep " + flags)).toEqual(file);
      }),
    ),
  );

  test("grep matches literals spanning block boundaries once and keeps original line numbers", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const prefix = "x".repeat(1024 * 1024 - 2);
        const input = prefix + "ERROR here\n\nINFO\nERROR next ERROR\n";
        const expected = "1:" + prefix + "ERROR here\n4:ERROR next ERROR\n";

        yield* fs.write("/long", bytes(input));

        const result = yield* ProcessEnv.run({ program: "grep", args: ["-nF", "ERROR", "long"] });

        expectResult(result, expected);
        expect(yield* Memenv.runShell("cat long | grep -nF ERROR")).toEqual(result);
      }),
    ));

  test("grep scans late matches after many blocks with no candidates", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const input = "INFO ok\n".repeat(262144) + "命中\n";

        yield* fs.write("/large", bytes(input));
        expectResult(yield* Memenv.runShell("grep -nF 命中 large"), "262145:命中\n");
      }),
    ));

  test("multiple files keep argument order and restart line numbers", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/a", bytes("one\nhit a\n"));
        yield* fs.write("/b", bytes("hit b\n"));
        expectResult(yield* Memenv.runShell("grep -nF hit b a"), "b:1:hit b\na:2:hit a\n");
      }),
    ));

  test("a missing file produces a diagnostic and status 2 even when another file matches", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;

        yield* fs.write("/ok", bytes("hit\n"));

        const result = yield* Memenv.runShell("grep -F hit missing ok");

        expect(result.exit).toMatchObject({ _tag: "Exited", code: 2 });
        expect(text(result.stdout)).toBe("ok:hit\n");
        expect(text(result.stderr)).toContain("missing");
      }),
    ));

  test("invalid regular expressions produce status 2, and literal mode accepts the same input", () =>
    run(
      Effect.gen(function* () {
        const invalid = yield* Memenv.runShell("echo '[' | grep '['");

        expect(invalid.exit).toMatchObject({ _tag: "Exited", code: 2 });
        expect(invalid.stderr.length).toBeGreaterThan(0);
        expectResult(yield* Memenv.runShell("echo '[' | grep -F '['"), "[\n");
      }),
    ));
});
