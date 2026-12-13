import { Bytes, Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const pipes = {
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
} as const;

export const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

// The docker CLI is the only handle on the daemon, so every operation is one
// invocation of it.
export const docker = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const handle = (args: ReadonlyArray<string>) =>
    spawner.spawn(ChildProcess.make("docker", args, pipes));

  return {
    // A caller that outlives the call owns the scope of the process.
    handle,
    run: (args: ReadonlyArray<string>, input?: Uint8Array) =>
      Effect.scoped(
        handle(args).pipe(
          Effect.flatMap((process) =>
            Effect.all(
              {
                stdout: process.stdout.pipe(Stream.runCollect, Effect.map(Bytes.concat)),
                stderr: process.stderr.pipe(Stream.runCollect, Effect.map(Bytes.concat)),
                input: Stream.run(
                  input === undefined ? Stream.empty : Stream.make(input),
                  process.stdin,
                ),
                exit: process.exitStatus,
              },
              { concurrency: "unbounded" },
            ),
          ),
        ),
      ),
  };
});
