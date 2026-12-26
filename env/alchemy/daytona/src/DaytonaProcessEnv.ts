import type * as Daytona from "@alchemy.run/daytona";
import { ProcessEnv } from "@trajs/env";
import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Cause, Data, Effect, Layer, Queue, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";

import * as internal from "#/internal/process-error.ts";
import { inSandbox, inSandboxScope, inSandboxStream } from "#/internal/sandbox.ts";

type Sandbox = Daytona.DaytonaSandbox | Daytona.ConnectedSandbox;

const Exit = Data.taggedEnum<ProcessEnv.Exit>();

const argvOf = (command: ProcessEnv.Command): readonly [string, ...ReadonlyArray<string>] => [
  command.program,
  ...(command.args ?? []),
];

const make = (sandbox: Sandbox, runtime: BaseRuntimeContext): ProcessEnv.ProcessEnv => ({
  spawn: (command) =>
    Effect.gen(function* () {
      const failed = internal.errorOf(command.program);

      const started = sandbox.start(argvOf(command), {
        cwd: command.directory,
        env: command.environment,
      });

      const process = yield* inSandboxScope(runtime, started).pipe(Effect.mapError(failed));

      yield* Effect.addFinalizer(() => inSandbox(runtime, process.kill()).pipe(Effect.ignore));

      const stdout = yield* Queue.unbounded<Uint8Array, ProcessEnv.ProcessError | Cause.Done>();
      const stderr = yield* Queue.unbounded<Uint8Array, ProcessEnv.ProcessError | Cause.Done>();

      yield* inSandboxStream(runtime, process.output).pipe(
        Stream.runForEach((chunk) =>
          Queue.offer(chunk.fd === "stdout" ? stdout : stderr, chunk.data).pipe(Effect.asVoid),
        ),
        Effect.catch((error) =>
          Queue.fail(stdout, failed(error)).pipe(
            Effect.andThen(Queue.fail(stderr, failed(error))),
            Effect.asVoid,
          ),
        ),
        Effect.ensuring(Queue.end(stdout).pipe(Effect.andThen(Queue.end(stderr)), Effect.asVoid)),
        Effect.forkScoped,
      );

      return {
        stdout: Stream.fromQueue(stdout),
        stderr: Stream.fromQueue(stderr),
        stdin: Sink.forEach((data: Uint8Array) =>
          inSandbox(runtime, process.write(data)).pipe(Effect.mapError(failed)),
        ),
        exit: inSandbox(runtime, process.wait).pipe(
          Effect.mapError(failed),
          Effect.map(({ exitCode }): ProcessEnv.Exit =>
            Exit.Exited({ code: ChildProcessSpawner.ExitCode(exitCode) }),
          ),
        ),
        // Daytona takes no signal, so killing the session ends the command.
        kill: () => inSandbox(runtime, process.kill()).pipe(Effect.mapError(failed)),
      };
    }),
});

export const layer = (
  sandbox: Sandbox,
): Layer.Layer<ProcessEnv.ProcessEnv, never, RuntimeContext> =>
  Layer.effect(
    ProcessEnv.ProcessEnv,
    Effect.map(RuntimeContext, (runtime) => make(sandbox, runtime)),
  );
