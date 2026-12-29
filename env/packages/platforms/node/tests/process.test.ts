import { EOL } from "node:os";
import { execPath } from "node:process";

import { ChildProcess, ChildProcessSpawner, CommandEnv, ProcessEnv, ShellEnv } from "@trajs/env";
import { Effect, Option, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import * as NodeCommandEnv from "#/NodeCommandEnv.ts";
import * as NodeProcessEnv from "#/NodeProcessEnv.ts";
import * as NodeShellEnv from "#/NodeShellEnv.ts";

test("the process layer provides the original Effect spawner without command or shell services", () =>
  Effect.gen(function* () {
    expect(yield* Effect.serviceOption(CommandEnv.CommandEnv)).toEqual(Option.none());
    expect(yield* Effect.serviceOption(ShellEnv.ShellEnv)).toEqual(Option.none());

    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = ChildProcess.make(execPath, ["-e", "process.stdout.write('ok')"]);

    expect(yield* spawner.string(child)).toBe("ok");
  }).pipe(Effect.provide(NodeProcessEnv.layer), Effect.runPromise));

test("the command layer runs a program with separate byte outputs", () =>
  Effect.gen(function* () {
    expect(yield* Effect.serviceOption(ProcessEnv.ProcessEnv)).toEqual(Option.none());
    expect(yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner)).toEqual(
      Option.none(),
    );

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
  }).pipe(Effect.provide(NodeCommandEnv.layer), Effect.runPromise));

test("the shell layer runs a script with separate text outputs", () =>
  Effect.gen(function* () {
    expect(yield* Effect.serviceOption(ProcessEnv.ProcessEnv)).toEqual(Option.none());
    expect(yield* Effect.serviceOption(CommandEnv.CommandEnv)).toEqual(Option.none());

    const result = yield* ShellEnv.run({ script: "echo out&& echo err>&2&& exit 7" });

    expect(result.stdout).toBe(`out${EOL}`);
    expect(result.stderr).toBe(`err${EOL}`);
    expect(result.exit).toEqual({ _tag: "Exited", code: 7 });
  }).pipe(Effect.provide(NodeShellEnv.layer), Effect.runPromise));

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
