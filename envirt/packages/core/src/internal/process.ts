import { resolve } from "node:path/posix";

import {
  type FileHandleEnv,
  type FileSystemEnv,
  ProcessEnv,
  ProcessError,
  ExitStatus,
  CommandEnv,
} from "@trajs/env";
import {
  Cause,
  Context,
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
import { ChildProcessSpawner } from "effect/process";

import type * as Command from "#/Command.ts";
import * as Pipe from "#/internal/pipe.ts";
import * as Temp from "#/internal/temp.ts";

export type Commands = ReadonlyMap<string, Command.Run<Services>>;

export type Services =
  | FileSystemEnv.FileSystemEnv
  | FileHandleEnv.FileHandleEnv
  | ProcessEnv.ProcessEnv
  | CommandEnv.CommandEnv;

export const make = (
  commands: Commands,
  services: Context.Context<Exclude<Services, ProcessEnv.ProcessEnv | CommandEnv.CommandEnv>>,
  scope: Scope.Scope,
) => {
  const start = Effect.fnUntraced(function* (
    owner: Scope.Scope,
    program: string,
    args: ReadonlyArray<string>,
    run: ReturnType<Command.Run<Services>>,
    ready: Effect.Effect<void, ProcessError, Scope.Scope> = Effect.void,
  ) {
    const stdin = yield* Pipe.make;
    const stdout = yield* Pipe.output;
    const stderr = yield* Pipe.output;

    const io = Stdio.make({
      args: Effect.succeed(args),
      stdin: Stream.fromQueue(stdin),
      stdout: stdout.sink,
      stderr: stderr.sink,
    });

    const task = Effect.gen(function* () {
      yield* ready;

      const context = Context.add(services, ProcessEnv.ProcessEnv, process).pipe(
        Context.add(CommandEnv.CommandEnv, runner),
        Context.add(Stdio.Stdio, io),
        Context.add(Scope.Scope, yield* Effect.scope),
      );

      return yield* run.pipe(
        Effect.setContext(context),
        Effect.mapError((cause) => ProcessError.failed(program, cause)),
      );
    }).pipe(Effect.scoped);

    const fiber = yield* Effect.acquireRelease(task.pipe(Effect.forkIn(owner)), Fiber.interrupt);

    fiber.addObserver(() => {
      Queue.shutdownUnsafe(stdin);
      Queue.endUnsafe(stdout.queue);
      Queue.endUnsafe(stderr.queue);
    });

    const exit: Effect.Effect<ExitStatus, ProcessError> = Fiber.await(fiber).pipe(
      Effect.flatMap(
        Exit.match({
          onSuccess: (code) =>
            Effect.succeed<ExitStatus>(
              ExitStatus.cases.Exited.make({ code: ChildProcessSpawner.ExitCode(code) }),
            ),
          onFailure: (cause) => {
            if (Cause.hasInterruptsOnly(cause))
              return Effect.succeed<ExitStatus>(ExitStatus.cases.Cancelled.make({}));

            const error = Cause.squash(cause);

            return Effect.fail(
              error instanceof ProcessError ? error : ProcessError.failed(program, error),
            );
          },
        }),
      ),
    );

    return {
      stdin: Sink.fromQueue(stdin),
      stdout: stdout.stream,
      stderr: stderr.stream,
      exit,
      cancel: Fiber.interrupt(fiber),
    };
  });

  const process: ProcessEnv.ProcessEnv = {
    spawn: Effect.fnUntraced(function* ({
      program,
      args = [],
      directory = "/",
      environment = Temp.environment(),
    }) {
      if (Predicate.isTagged(scope.state, "Closed")) {
        return yield* ProcessError.unavailable(program, "Process environment closed");
      }

      const run = commands.get(program);

      if (!run) return yield* ProcessError.notFound(program);

      return yield* start(
        scope,
        program,
        args,
        Effect.suspend(() => run({ args, directory: resolve("/", directory), environment })),
      );
    }),
  };

  const runner = ProcessEnv.makeCommandEnv(process);

  return { process, runner, start };
};
