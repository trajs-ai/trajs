import { resolve } from "node:path/posix";

import { type FileSystemEnv, type ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import {
  Cause,
  Context,
  Data,
  Effect,
  Exit,
  Fiber,
  Predicate,
  Queue,
  Scope,
  Sink,
  Stdio,
  Stream,
} from "effect";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Dependencies, Registry } from "#/internal/command.ts";
import * as Pipe from "#/internal/pipe.ts";
import type { Storage } from "#/internal/storage.ts";

const Status = Data.taggedEnum<ProcessEnv.Exit>();

export const make = <R>(
  commands: Registry<R>,
  services: Context.Context<Dependencies<R> | Storage>,
  sandbox: Context.Context<FileSystemEnv.FileSystemEnv | ObjectStorageEnv.ObjectStorageEnv>,
  scope: Scope.Scope,
): ProcessEnv.ProcessEnv => {
  const process: ProcessEnv.ProcessEnv = {
    spawn: Effect.fnUntraced(function* ({ program, args = [], directory = "/", environment = {} }) {
      if (Predicate.isTagged(scope.state, "Closed")) {
        return yield* ProcessEnv.ProcessError.unavailable(program, "Sandbox closed");
      }

      const run = commands.get(program);

      if (!run) return yield* ProcessEnv.ProcessError.notFound(program);

      const stdin = yield* Pipe.make;
      const stdout = yield* Pipe.output;
      const stderr = yield* Pipe.output;

      const io = Stdio.make({
        args: Effect.succeed(args),
        stdin: Stream.fromQueue(stdin),
        stdout: stdout.sink,
        stderr: stderr.sink,
      });

      let signal: ChildProcess.Signal | undefined;

      const task = Effect.gen(function* () {
        const context = Context.add(sandbox, ProcessEnv.ProcessEnv, process).pipe(
          Context.add(Stdio.Stdio, io),
          Context.add(Scope.Scope, yield* Effect.scope),
        );

        return yield* run({ args, directory: resolve("/", directory), environment }).pipe(
          Effect.provideContext(context),
          Effect.setContext(services),
        );
      }).pipe(Effect.scoped);

      const fiber = yield* Effect.acquireRelease(task.pipe(Effect.forkIn(scope)), Fiber.interrupt);

      fiber.addObserver(() => {
        Queue.shutdownUnsafe(stdin);
        Queue.endUnsafe(stdout.queue);
        Queue.endUnsafe(stderr.queue);
      });

      const exit: Effect.Effect<ProcessEnv.Exit, ProcessEnv.ProcessError> = Fiber.await(fiber).pipe(
        Effect.flatMap(
          Exit.match({
            onSuccess: (code) =>
              Effect.succeed<ProcessEnv.Exit>(
                Status.Exited({ code: ChildProcessSpawner.ExitCode(code) }),
              ),
            onFailure: (cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.succeed<ProcessEnv.Exit>(Status.Signaled({ signal: signal ?? "SIGTERM" }))
                : Effect.fail(ProcessEnv.ProcessError.failed(program, Cause.squash(cause))),
          }),
        ),
      );

      return {
        stdin: Sink.fromQueue(stdin),
        stdout: stdout.stream,
        stderr: stderr.stream,
        exit,
        kill: (options?: ChildProcess.KillOptions) =>
          Effect.suspend(() => {
            signal ??= options?.killSignal ?? "SIGTERM";

            return Fiber.interrupt(fiber);
          }),
      };
    }),
  };

  return process;
};
