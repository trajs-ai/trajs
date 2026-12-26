import type { ProcessEvent } from "@distilled.cloud/e2b/process";
import * as SandboxProcess from "@distilled.cloud/e2b/process";
import { ProcessEnv } from "@trajs/env";
import { Cause, Data, Deferred, Effect, Layer, Match, Option, Queue, Sink, Stream } from "effect";
import * as Base64 from "effect/encoding/Base64";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";

import * as internal from "#/internal/process-error.ts";

const Exit = Data.taggedEnum<ProcessEnv.Exit>();

const signalNames: ReadonlyMap<string, ChildProcess.Signal> = new Map([
  ["hangup", "SIGHUP"],
  ["interrupt", "SIGINT"],
  ["quit", "SIGQUIT"],
  ["illegal instruction", "SIGILL"],
  ["trace/breakpoint trap", "SIGTRAP"],
  ["aborted", "SIGABRT"],
  ["bus error", "SIGBUS"],
  ["floating point exception", "SIGFPE"],
  ["killed", "SIGKILL"],
  ["user defined signal 1", "SIGUSR1"],
  ["segmentation fault", "SIGSEGV"],
  ["user defined signal 2", "SIGUSR2"],
  ["broken pipe", "SIGPIPE"],
  ["alarm clock", "SIGALRM"],
  ["terminated", "SIGTERM"],
  ["stack fault", "SIGSTKFLT"],
  ["child exited", "SIGCHLD"],
  ["continued", "SIGCONT"],
  ["stopped (signal)", "SIGSTOP"],
  ["stopped", "SIGTSTP"],
  ["stopped (tty input)", "SIGTTIN"],
  ["stopped (tty output)", "SIGTTOU"],
  ["urgent I/O condition", "SIGURG"],
  ["CPU time limit exceeded", "SIGXCPU"],
  ["file size limit exceeded", "SIGXFSZ"],
  ["virtual timer expired", "SIGVTALRM"],
  ["profiling timer expired", "SIGPROF"],
  ["window changed", "SIGWINCH"],
  ["I/O possible", "SIGIO"],
  ["power failure", "SIGPWR"],
  ["bad system call", "SIGSYS"],
]);

const signalOf = (status: string): ChildProcess.Signal | undefined => {
  const match = /^signal: (.*?)(?: \(core dumped\))?$/.exec(status);
  const name = match?.[1];

  return name === undefined ? undefined : signalNames.get(name);
};

const exitOf = ({
  exited,
  exitCode,
  status,
}: Extract<ProcessEvent, { readonly _tag: "End" }>): ProcessEnv.Exit => {
  const signal = exited ? undefined : signalOf(status);

  return signal === undefined
    ? Exit.Exited({ code: ChildProcessSpawner.ExitCode(exitCode) })
    : Exit.Signaled({ signal });
};

export const layer: Layer.Layer<ProcessEnv.ProcessEnv, never, SandboxProcess.EnvdOpContext> =
  Layer.effect(
    ProcessEnv.ProcessEnv,
    Effect.gen(function* () {
      const context = yield* Effect.context<SandboxProcess.EnvdOpContext>();

      const inSandbox = <A, E>(effect: Effect.Effect<A, E, SandboxProcess.EnvdOpContext>) =>
        Effect.provideContext(effect, context);

      return {
        spawn: (command) =>
          Effect.gen(function* () {
            const failed = internal.errorOf(command.program);

            const stdout = yield* Queue.unbounded<
              Uint8Array,
              ProcessEnv.ProcessError | Cause.Done
            >();

            const stderr = yield* Queue.unbounded<
              Uint8Array,
              ProcessEnv.ProcessError | Cause.Done
            >();

            const started = yield* Deferred.make<number, ProcessEnv.ProcessError>();
            const exited = yield* Deferred.make<ProcessEnv.Exit, ProcessEnv.ProcessError>();

            const fail = (error: ProcessEnv.ProcessError) =>
              Effect.all(
                [
                  Deferred.fail(started, error),
                  Deferred.fail(exited, error),
                  Queue.fail(stdout, error),
                  Queue.fail(stderr, error),
                ],
                { discard: true },
              );

            yield* SandboxProcess.startProcess({
              process: {
                cmd: command.program,
                args: [...(command.args ?? [])],
                envs: command.environment,
                cwd: command.directory,
              },
              stdin: true,
            }).pipe(
              Stream.provideContext(context),
              Stream.runForEach((event) =>
                Match.value(event).pipe(
                  Match.tags({
                    Start: ({ pid }) => Deferred.succeed(started, pid),
                    Stdout: ({ data }) => Queue.offer(stdout, data),
                    Pty: ({ data }) => Queue.offer(stdout, data),
                    Stderr: ({ data }) => Queue.offer(stderr, data),
                    End: (event) => Deferred.succeed(exited, exitOf(event)),
                    KeepAlive: () => Effect.void,
                  }),
                  Match.exhaustive,
                  Effect.asVoid,
                ),
              ),
              Effect.catch((error) => fail(failed(error))),
              Effect.andThen(
                Deferred.isDone(exited).pipe(
                  Effect.flatMap((done) =>
                    done
                      ? Effect.void
                      : fail(
                          ProcessEnv.ProcessError.failed(
                            command.program,
                            "envd closed the process stream before the process exited",
                          ),
                        ),
                  ),
                ),
              ),
              Effect.ensuring(
                Effect.all([Queue.end(stdout), Queue.end(stderr)], { discard: true }),
              ),
              Effect.forkScoped,
            );

            const pid = yield* Deferred.await(started);

            const signal = (
              value: "SIGNAL_SIGTERM" | "SIGNAL_SIGKILL",
            ): Effect.Effect<void, ProcessEnv.ProcessError> =>
              inSandbox(SandboxProcess.sendProcessSignal({ process: { pid }, signal: value })).pipe(
                Effect.mapError(failed),
                Effect.asVoid,
              );

            const kill = (
              options?: ChildProcess.KillOptions,
            ): Effect.Effect<void, ProcessEnv.ProcessError> =>
              Effect.gen(function* () {
                const value =
                  options?.killSignal === "SIGTERM" ? "SIGNAL_SIGTERM" : "SIGNAL_SIGKILL";

                yield* signal(value);

                if (value === "SIGNAL_SIGKILL" || options?.forceKillAfter === undefined) return;

                const settled = yield* Deferred.await(exited).pipe(
                  Effect.timeoutOption(options.forceKillAfter),
                );

                if (Option.isNone(settled)) yield* signal("SIGNAL_SIGKILL");
              });

            yield* Effect.addFinalizer(() =>
              Deferred.isDone(exited).pipe(
                Effect.flatMap((done) => (done ? Effect.void : kill().pipe(Effect.ignore))),
              ),
            );

            return {
              stdout: Stream.fromQueue(stdout),
              stderr: Stream.fromQueue(stderr),
              stdin: Sink.forEach((data: Uint8Array) =>
                inSandbox(
                  SandboxProcess.sendProcessInput({
                    process: { pid },
                    input: { stdin: Base64.encode(data) },
                  }),
                ).pipe(Effect.mapError(failed), Effect.asVoid),
              ).pipe(
                Sink.ensuring(
                  inSandbox(SandboxProcess.closeProcessStdin({ process: { pid } })).pipe(
                    Effect.ignore,
                  ),
                ),
                Sink.orElse(() => Sink.drain),
              ),
              exit: Deferred.await(exited),
              kill,
            };
          }),
      };
    }),
  );
