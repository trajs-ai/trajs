import {
  Cause,
  Data,
  Effect,
  Exit,
  Fiber,
  FiberSet,
  Predicate,
  Queue,
  Scope,
  Sink,
  Stream,
} from "effect";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";

import { FileHandleEnv } from "#/FileHandleEnv.ts";
import { FileSystemEnv } from "#/FileSystemEnv.ts";
import * as Host from "#/internal/wasi/host.ts";
import { adapter } from "#/internal/wasi/runner.ts";
import * as ProcessEnv from "#/ProcessEnv.ts";
import { type Program, WasmRuntime } from "#/WasmRuntime.ts";

const Status = Data.taggedEnum<ProcessEnv.Exit>();
const pipe = Queue.bounded<Uint8Array, Cause.Done>(8);
const pipes = Effect.all({ stdin: pipe, stdout: pipe, stderr: pipe });

const inputOf = Effect.fnUntraced(function* (
  fs: FileSystemEnv,
  { program, args = [], directory = "/", environment = {} }: ProcessEnv.Command,
) {
  const failed = (cause: unknown) => ProcessEnv.ProcessError.failed(program, cause);
  const cwd = Host.resolve("/", directory);

  if (!cwd) return yield* failed("Invalid working directory");

  const info = yield* fs.stat(cwd).pipe(Effect.mapError(failed));

  if (info.type !== "directory") return yield* failed("Not a directory: " + cwd);

  const argv = [program, ...args];
  const env = Object.entries({ ...environment, PWD: cwd });

  if (
    argv.some((arg) => arg.includes("\0")) ||
    env.some(([key, value]) => key.includes("=") || key.includes("\0") || value.includes("\0"))
  ) {
    return yield* failed("Invalid WASI argument or environment");
  }

  return JSON.stringify({ args: argv, env: env.map(([key, value]) => key + "=" + value) });
});

export const bind = Effect.fnUntraced(function* (name: string, program: Program) {
  const runtime = yield* WasmRuntime;
  const fs = yield* FileSystemEnv;
  const handles = yield* FileHandleEnv;
  const owner = yield* Effect.scope;

  const run = yield* Effect.tryPromise({
    try: () => runtime.prepare(program, adapter),
    catch: (cause) => ProcessEnv.ProcessError.unavailable(name, cause),
  });

  const spawn: ProcessEnv.ProcessEnv["spawn"] = Effect.fnUntraced(function* (command) {
    if (command.program !== name) return yield* ProcessEnv.ProcessError.notFound(command.program);

    if (Predicate.isTagged(owner.state, "Closed")) {
      return yield* ProcessEnv.ProcessError.unavailable(name, "Process environment closed");
    }

    const input = yield* inputOf(fs, command);
    const io = yield* pipes;
    let signal: ChildProcess.Signal | undefined;

    const task = Effect.gen(function* () {
      // Finalizers run in reverse order. Join pending calls before closing their files.
      const files = yield* Scope.fork(yield* Effect.scope);
      const host = Host.make(fs, handles, files, io);
      const execute = yield* FiberSet.makeRuntimePromise();

      return yield* Effect.callback<number, ProcessEnv.ProcessError>((resume, abort) => {
        const done = run(
          input,
          (request) => {
            if (abort.aborted) return Promise.reject(abort.reason);

            return execute(host(request), { signal: abort });
          },
          abort,
        ).then(
          (code) => resume(Effect.succeed(code)),
          (cause) => resume(ProcessEnv.ProcessError.failed(name, cause)),
        );

        return Effect.promise(() => done);
      });
    }).pipe(Effect.scoped);

    const fiber = yield* Effect.acquireRelease(task.pipe(Effect.forkIn(owner)), Fiber.interrupt);

    fiber.addObserver(() => {
      Queue.shutdownUnsafe(io.stdin);
      Queue.endUnsafe(io.stdout);
      Queue.endUnsafe(io.stderr);
    });

    const exit = Effect.gen(function* () {
      const result = yield* Fiber.await(fiber);

      if (Exit.isSuccess(result)) {
        return Status.Exited({ code: ChildProcessSpawner.ExitCode(result.value) });
      }

      if (Cause.hasInterruptsOnly(result.cause)) {
        return Status.Signaled({ signal: signal ?? "SIGTERM" });
      }

      const error = Cause.squash(result.cause);

      if (error instanceof ProcessEnv.ProcessError) return yield* error;

      return yield* ProcessEnv.ProcessError.failed(name, error);
    });

    return {
      stdin: Sink.fromQueue(io.stdin),
      stdout: Stream.fromQueue(io.stdout),
      stderr: Stream.fromQueue(io.stderr),
      exit,
      kill: (options?: ChildProcess.KillOptions) =>
        Effect.suspend(() => {
          signal ??= options?.killSignal ?? "SIGTERM";

          return Fiber.interrupt(fiber);
        }),
    };
  });

  return { spawn };
});
