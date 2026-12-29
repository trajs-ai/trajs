import { Context, Effect, Layer, Match, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Scope } from "effect/Scope";

import { CommandEnv } from "#/CommandEnv.ts";
import { ProcessError } from "#/ProcessError.ts";
import type { Command, ExitStatus } from "#/ProcessTypes.ts";

export interface ProcessHandle {
  readonly stdout: Stream.Stream<Uint8Array, ProcessError>;

  readonly stderr: Stream.Stream<Uint8Array, ProcessError>;

  readonly stdin: Sink.Sink<void, Uint8Array, never, ProcessError>;

  readonly exit: Effect.Effect<ExitStatus, ProcessError>;

  readonly cancel: Effect.Effect<void, ProcessError>;
}

export interface ProcessEnv {
  readonly spawn: (command: Command) => Effect.Effect<ProcessHandle, ProcessError, Scope>;
}

export const ProcessEnv = Context.Service<ProcessEnv, ProcessEnv>("@trajs/env/ProcessEnv");

const errorOf = (program: string, error: PlatformError): ProcessError =>
  Match.value(error.reason).pipe(
    Match.tag("NotFound", () => ProcessError.notFound(program)),
    Match.tag("PermissionDenied", () => ProcessError.permissionDenied(program)),
    Match.orElse(() => ProcessError.failed(program, error)),
  );

export const layer: Layer.Layer<ProcessEnv, never, ChildProcessSpawner.ChildProcessSpawner> =
  Layer.effect(
    ProcessEnv,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      return {
        spawn: Effect.fnUntraced(function* (command) {
          const failed = (error: PlatformError) => errorOf(command.program, error);

          const child = ChildProcess.make(command.program, [...(command.args ?? [])], {
            cwd: command.directory,
            env: command.environment,
            extendEnv: true,
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
          });

          const handle = yield* spawner.spawn(child).pipe(Effect.mapError(failed));

          const cancel = yield* handle.isRunning.pipe(
            Effect.flatMap((running) => (running ? handle.kill() : Effect.void)),
            Effect.mapError(failed),
            Effect.cached,
          );

          return {
            stdout: handle.stdout.pipe(Stream.mapError(failed)),
            stderr: handle.stderr.pipe(Stream.mapError(failed)),
            stdin: handle.stdin.pipe(Sink.mapError(failed)),
            exit: handle.exitStatus.pipe(Effect.mapError(failed)),
            cancel,
          };
        }),
      };
    }),
  );

export const makeCommandEnv = (host: ProcessEnv): CommandEnv => ({
  run: Effect.fnUntraced(function* (command) {
    const process = yield* host.spawn(command);

    const [stdout, stderr, exit] = yield* Effect.all(
      [
        process.stdout.pipe(Stream.mkUint8Array),
        process.stderr.pipe(Stream.mkUint8Array),
        process.exit,
        Stream.run(Stream.empty, process.stdin),
      ],
      { concurrency: "unbounded" },
    );

    return { stdout, stderr, exit };
  }, Effect.scoped),
});

export const layerCommand: Layer.Layer<CommandEnv, never, ProcessEnv> = Layer.effect(
  CommandEnv,
  ProcessEnv.pipe(Effect.map(makeCommandEnv)),
);
