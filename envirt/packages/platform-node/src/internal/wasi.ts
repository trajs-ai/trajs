import { resolve } from "node:path";
import { execPath } from "node:process";
import { fileURLToPath } from "node:url";

import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import { FileSystemEnv, FileSystemError, ProcessEnv } from "@trajs/env";
import { Command } from "@trajs/envirt";
import { Context, Effect, Layer, Option, Stdio, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const runner = fileURLToPath(new URL("./wasi-runner.mjs", import.meta.url));
const encoder = new TextEncoder();

const run = Effect.fnUntraced(function* (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  name: string,
  argv: ReadonlyArray<string>,
  { args, directory, environment }: Command.Invocation,
) {
  const fs = yield* FileSystemEnv.FileSystemEnv;

  if ((yield* fs.stat(directory)).type !== "directory")
    return yield* FileSystemError.typeMismatch(directory, "directory");

  const io = yield* Stdio.Stdio;

  const invocation = JSON.stringify({
    args: [name, ...args],
    env: { ...environment, PWD: directory },
  });

  // Keep guest arguments, stderr and exit status separate from Node's own process state.
  const child = ChildProcess.make(execPath, argv, {
    env: {},
    stdin: io.stdin,
    additionalFds: {
      fd3: { type: "input", stream: Stream.make(encoder.encode(invocation)) },
      fd4: { type: "output" },
      fd5: { type: "output" },
    },
  });

  const handle = yield* spawner.spawn(child);

  const { code, diagnostic, status } = yield* Effect.all(
    {
      code: handle.exitCode,
      diagnostic: handle.stderr.pipe(Stream.decodeText(), Stream.splitLines, Stream.runLast),
      status: handle.getOutputFd(5).pipe(Stream.runHead),
      stdout: Command.write(handle.stdout),
      stderr: Command.write(handle.getOutputFd(4), { stream: "stderr" }),
    },
    { concurrency: "unbounded" },
  );

  if (code !== 0 || Option.isNone(status)) {
    const message = Option.getOrElse(diagnostic, () => "WASI runner exited without a status");

    return yield* ProcessEnv.ProcessError.unavailable(name, message);
  }

  return status.value[0];
});

export const make = Effect.fnUntraced(function* (
  root: string,
  modules: Readonly<Record<string, string>> = {},
) {
  const entries = Object.entries(modules);

  if (entries.length === 0) return [];

  const platform = yield* NodeChildProcessSpawner.layer.pipe(Layer.build);
  const spawner = Context.get(platform, ChildProcessSpawner.ChildProcessSpawner);

  return entries.map(([name, path]) => {
    const argv = ["--disable-warning=ExperimentalWarning", runner, resolve(path), root];

    return Command.make(name, {
      dependencies: [FileSystemEnv.FileSystemEnv],
      run: (invocation) => run(spawner, name, argv, invocation),
    });
  });
});
