import { execPath } from "node:process";

import { ChildProcess, ChildProcessSpawner, ProcessEnv, CommandEnv } from "@trajs/env";
import { Effect, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import * as NodeProcessEnv from "#/NodeProcessEnv.ts";

test("one layer provides command execution and the original Effect spawner", () =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = ChildProcess.make(execPath, ["-e", "process.stdout.write('ok')"]);

    expect(yield* spawner.string(child)).toBe("ok");

    const result = yield* CommandEnv.run({
      program: execPath,
      args: [
        "-e",
        "process.stdout.write('out'); process.stderr.write('err'); process.exitCode = 7",
      ],
    });

    expect(new TextDecoder().decode(result.stdout)).toBe("out");
    expect(new TextDecoder().decode(result.stderr)).toBe("err");
    expect(result.exit).toEqual({ _tag: "Exited", code: 7 });
  }).pipe(Effect.provide(NodeProcessEnv.layer), Effect.runPromise));

test("cancelling twice preserves the observed native exit", () =>
  Effect.gen(function* () {
    const host = yield* ProcessEnv.ProcessEnv;

    const handle = yield* host.spawn({
      program: execPath,
      args: ["-e", "process.stdin.resume(); process.stdout.write('ready')"],
    });

    yield* handle.stdout.pipe(Stream.runHead);
    yield* handle.cancel;
    const exit = yield* handle.exit;
    yield* handle.cancel;

    expect(yield* handle.exit).toEqual(exit);
    expect(exit._tag).toBe("Signaled");
  }).pipe(Effect.scoped, Effect.provide(NodeProcessEnv.layer), Effect.runPromise));
