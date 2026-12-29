import { type ProcessEnv, ProcessError } from "@trajs/env";
import { Effect, Sink, Stream } from "effect";

import * as Process from "#/internal/process.ts";

const errorOf = (program: string, cause: unknown): ProcessError => {
  if (cause instanceof Error && "code" in cause) {
    if (cause.code === "ENOENT") return ProcessError.notFound(program);

    if (cause.code === "EACCES" || cause.code === "EPERM")
      return ProcessError.permissionDenied(program);
  }

  return ProcessError.failed(program, cause);
};

export const spawn: ProcessEnv.ProcessEnv["spawn"] = Effect.fnUntraced(function* ({
  program,
  args = [],
  directory,
  environment,
}) {
  const failed = (cause: unknown) => ProcessError.failed(program, cause);

  const { child, exit, cancel } = yield* Process.spawn(
    Effect.try({
      try: () =>
        Bun.spawn([program, ...args], {
          cwd: directory,
          env: { ...Bun.env, ...environment },
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
        }),
      catch: (cause) => errorOf(program, cause),
    }),
    failed,
  );

  return {
    stdout: Stream.fromReadableStream({ evaluate: () => child.stdout, onError: failed }),
    stderr: Stream.fromReadableStream({ evaluate: () => child.stderr, onError: failed }),
    stdin: Sink.forEach((bytes: Uint8Array) =>
      Effect.tryPromise({
        try: async () => {
          await child.stdin.write(bytes);
          await child.stdin.flush();
        },
        catch: failed,
      }),
    ).pipe(
      Sink.mapEffect(() =>
        Effect.tryPromise({
          try: async () => {
            await child.stdin.end();
          },
          catch: failed,
        }),
      ),
    ),
    exit,
    cancel,
  };
});
