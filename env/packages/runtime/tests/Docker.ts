import { execFileSync } from "node:child_process";

import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const pipes = {
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
} as const;

// The docker CLI is the only handle on the daemon, so every operation is one
// invocation of it.
export const docker = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const handle = (args: ReadonlyArray<string>) =>
    spawner.spawn(ChildProcess.make("docker", args, pipes));

  return {
    // A caller that outlives the call owns the scope of the process.
    handle,
    // The CLI answers text, so a run decodes both pipes.
    run: (args: ReadonlyArray<string>) =>
      handle(args).pipe(
        Effect.flatMap((process) =>
          Effect.all(
            {
              stdout: process.stdout.pipe(Stream.decodeText(), Stream.mkString),
              stderr: process.stderr.pipe(Stream.decodeText(), Stream.mkString),
              input: Stream.run(Stream.empty, process.stdin),
              exit: process.exitStatus,
            },
            { concurrency: "unbounded" },
          ),
        ),
        Effect.scoped,
      ),
  };
});

// Probing for the daemon and reading the result of a run stay outside an
// Effect.
export const dockerCli = (...args: ReadonlyArray<string>): string =>
  execFileSync("docker", [...args], { encoding: "utf8" });
