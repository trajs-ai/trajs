import { resolve } from "node:path";

import { ProcessEnv } from "@trajs/env";
import { Command } from "@trajs/envirt";
import { Context, Deferred, Effect, Layer, Predicate, Stdio, Stream } from "effect";

const runner = Bun.fileURLToPath(new URL("./wasi-runner.mjs", import.meta.url));

const run = Effect.fnUntraced(function* (
  name: string,
  argv: Array<string>,
  { args, directory, environment }: Command.Invocation,
) {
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

export const layer = (root: string) => {
  const cwd = resolve();

  return Layer.succeed(Command.Wasi, {
    run: (name, path, invocation) =>
      run(name, [process.execPath, runner, resolve(cwd, path), root], invocation),
  });
};
