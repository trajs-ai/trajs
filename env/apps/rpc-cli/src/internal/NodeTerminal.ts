// `effect/process` is the only route to a process, so this adapter lives on the
// unstable surface of the platform.
// @effect-diagnostics unstableApiUsage:off
import { TerminalEnv } from "@trajs/env";
import { Effect, Layer, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

// A command states variables it adds to the terminal's own environment, which
// is the inherited environment extended.
const toChildProcess = (command: TerminalEnv.Command) =>
  ChildProcess.make(command.program, [...(command.args ?? [])], {
    // A pty needs a native allocation the platform layer does not carry, so a
    // command that asks for one gets pipes.
    cwd: command.directory,
    env: command.environment,
    extendEnv: true,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });

export const layer: Layer.Layer<
  TerminalEnv.Terminal,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Layer.effect(
  TerminalEnv.Terminal,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    return {
      spawn: (command) =>
        Effect.gen(function* () {
          const failed = (cause: unknown) =>
            TerminalEnv.TerminalError.failed(command.program, cause);

          const handle = yield* spawner
            .spawn(toChildProcess(command))
            .pipe(Effect.mapError(failed));

          return {
            stdout: handle.stdout.pipe(Stream.mapError(failed)),
            stderr: handle.stderr.pipe(Stream.mapError(failed)),
            // A program that exits before its input ends closes the pipe, so a
            // write to it fails. The exit is the result, so the write is dropped.
            stdin: handle.stdin.pipe(
              Sink.orElse(() => Sink.drain),
              Sink.mapError(failed),
            ),
            exit: handle.exitStatus.pipe(Effect.mapError(failed)),
            kill: (options) => handle.kill(options).pipe(Effect.mapError(failed)),
          };
        }),
    };
  }),
);
