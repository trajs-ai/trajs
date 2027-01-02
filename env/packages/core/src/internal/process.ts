import { Effect, type Scope, Sink, Stream } from "effect";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

import type { ProcessEnv } from "#/ProcessEnv.ts";
import type { ProcessError } from "#/ProcessError.ts";

interface ChildProcessHandle<E> {
  readonly stdout: Stream.Stream<Uint8Array, E>;
  readonly stderr: Stream.Stream<Uint8Array, E>;
  readonly stdin: Sink.Sink<void, Uint8Array, never, E>;
  readonly exitStatus: Effect.Effect<ChildProcessSpawner.ExitStatus, E>;
  readonly isRunning: Effect.Effect<boolean, E>;
  readonly kill: () => Effect.Effect<void, E>;
}

export const make = <E>(options: {
  readonly spawn: (
    command: ChildProcess.Command,
  ) => Effect.Effect<ChildProcessHandle<E>, E, Scope.Scope>;
  readonly mapError: (program: string, error: E) => ProcessError;
}): ProcessEnv => {
  const spawn: ProcessEnv["spawn"] = Effect.fnUntraced(function* (command) {
    const { program, args = [], directory, environment } = command;
    const mapError = (error: E) => options.mapError(program, error);

    const child = ChildProcess.make(program, args, {
      cwd: directory,
      env: environment,
      extendEnv: true,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });

    const handle = yield* options.spawn(child).pipe(Effect.mapError(mapError));

    const cancel = yield* handle.isRunning.pipe(
      Effect.flatMap((running) => (running ? handle.kill() : Effect.void)),
      Effect.mapError(mapError),
      Effect.cached,
    );

    return {
      stdout: handle.stdout.pipe(Stream.mapError(mapError)),
      stderr: handle.stderr.pipe(Stream.mapError(mapError)),
      stdin: handle.stdin.pipe(Sink.mapError(mapError)),
      exit: handle.exitStatus.pipe(Effect.mapError(mapError)),
      cancel,
    };
  });

  return { spawn };
};
