import { resolve } from "node:path";

import { FileSystemEnv, FileSystemError, ProcessEnv } from "@trajs/env";
import { Command } from "@trajs/envirt";
import { Context, Deferred, Effect, Predicate, Stdio, Stream } from "effect";

const runner = Bun.fileURLToPath(new URL("./wasi-runner.mjs", import.meta.url));

const run = Effect.fnUntraced(function* (
  name: string,
  argv: Array<string>,
  { args, directory, environment }: Command.Invocation,
) {
  const fs = yield* FileSystemEnv.FileSystemEnv;

  if ((yield* fs.stat(directory)).type !== "directory")
    return yield* FileSystemError.typeMismatch(directory, "directory");

  const io = yield* Stdio.Stdio;
  const status = yield* Deferred.make<number | string>();
  const unavailable = (cause: unknown) => ProcessEnv.ProcessError.unavailable(name, cause);
  const signal = yield* Effect.abortSignal;

  const child = yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        Bun.spawn(argv, {
          env: {},
          stdin: io.stdin.pipe(Stream.toReadableStreamWith(Context.empty(), { signal })),
          stdout: "pipe",
          stderr: "pipe",
          ipc(message: number | string) {
            Deferred.doneUnsafe(status, Effect.succeed(message));
          },
          onDisconnect() {
            Deferred.doneUnsafe(status, Effect.succeed("WASI runner exited without a status"));
          },
        }),
      catch: unavailable,
    }),
    (child) =>
      Effect.promise(async () => {
        if (child.exitCode === null) child.kill();
        await child.exited;
      }),
  );

  yield* Effect.try({
    try: () => child.send({ args: [name, ...args], env: { ...environment, PWD: directory } }),
    catch: unavailable,
  });

  const { code, result } = yield* Effect.all(
    {
      code: Effect.promise(() => child.exited),
      result: Deferred.await(status),
      stdout: Command.write(
        Stream.fromReadableStream({ evaluate: () => child.stdout, onError: unavailable }),
      ),
      stderr: Command.write(
        Stream.fromReadableStream({ evaluate: () => child.stderr, onError: unavailable }),
        { stream: "stderr" },
      ),
    },
    { concurrency: "unbounded" },
  );

  if (Predicate.isString(result)) return yield* unavailable(result);

  if (code !== 0) return yield* unavailable("WASI runner exited with code " + code);

  return result;
});

export const make = (root: string, modules: Readonly<Record<string, string>> = {}) =>
  Object.entries(modules).map(([name, path]) => {
    const argv = [process.execPath, runner, resolve(path), root];

    return Command.make(name, {
      dependencies: [FileSystemEnv.FileSystemEnv],
      run: (invocation) => run(name, argv, invocation),
    });
  });
