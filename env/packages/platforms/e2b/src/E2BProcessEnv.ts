import * as SandboxProcess from "@distilled.cloud/e2b/process";
import { ProcessEnv, ProcessError, type Command, ExitStatus, type CommandEnv } from "@trajs/env";
import {
  type Cause,
  type Context,
  Deferred,
  Effect,
  Layer,
  Match,
  Queue,
  Sink,
  Stream,
} from "effect";
import * as Base64 from "effect/encoding/Base64";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";

import * as internal from "#/internal/process-error.ts";

const Exit = ExitStatus.cases;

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
  const name = match?.[1] ?? status;

  return signalNames.get(name);
};

type End = Extract<SandboxProcess.ProcessEvent, { readonly _tag: "End" }>;

const exitOf = ({ exited, exitCode, status }: End): ExitStatus => {
  if (exited) return Exit.Exited.make({ code: ChildProcessSpawner.ExitCode(exitCode) });

  const signal = signalOf(status);

  return signal === undefined ? Exit.Unknown.make({ status }) : Exit.Signaled.make({ signal });
};

const spawn = (context: Context.Context<SandboxProcess.EnvdOpContext>) =>
  Effect.fnUntraced(function* (command: Command) {
    const inSandbox = Effect.provideContext(context);
    const failed = internal.errorOf(command.program);

    const stdout = yield* Queue.bounded<Uint8Array, ProcessError | Cause.Done>(8);
    const stderr = yield* Queue.bounded<Uint8Array, ProcessError | Cause.Done>(8);

    const started = yield* Deferred.make<number, ProcessError>();
    const exited = yield* Deferred.make<ExitStatus, ProcessError>();

    const fail = (error: ProcessError) =>
      Effect.all(
        [
          Deferred.fail(started, error),
          Deferred.fail(exited, error),
          Queue.fail(stdout, error),
          Queue.fail(stderr, error),
        ],
        { discard: true },
      );

    const failProcess = (message: string) => fail(ProcessError.failed(command.program, message));

    const finish = Effect.fnUntraced(function* (event: End) {
      if (!(yield* Deferred.isDone(started))) {
        return yield* failProcess(event.error ?? "envd ended the process before reporting its PID");
      }

      yield* Deferred.succeed(exited, exitOf(event));
    });

    const onEvent = Match.type<SandboxProcess.ProcessEvent>().pipe(
      Match.tagsExhaustive({
        Start: ({ pid }) => Deferred.succeed(started, pid),
        Stdout: ({ data }) => Queue.offer(stdout, data),
        Pty: ({ data }) => Queue.offer(stdout, data),
        Stderr: ({ data }) => Queue.offer(stderr, data),
        End: finish,
        KeepAlive: () => Effect.void,
      }),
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
      Stream.runForEach(onEvent),
      Effect.matchEffect({
        onFailure: (error) => fail(failed(error)),
        onSuccess: () =>
          Deferred.isDone(exited).pipe(
            Effect.flatMap((done) =>
              done
                ? Effect.void
                : failProcess("envd closed the process stream before the process exited"),
            ),
          ),
      }),
      Effect.ensuring(Effect.all([Queue.end(stdout), Queue.end(stderr)], { discard: true })),
      Effect.forkScoped,
    );

    const pid = yield* Deferred.await(started);

    const cancel = yield* Deferred.isDone(exited).pipe(
      Effect.flatMap((done) =>
        done
          ? Effect.void
          : SandboxProcess.sendProcessSignal({
              process: { pid },
              signal: "SIGNAL_SIGKILL",
            }).pipe(inSandbox, Effect.mapError(failed), Effect.asVoid),
      ),
      Effect.cached,
    );

    yield* Effect.addFinalizer(() => cancel.pipe(Effect.ignore));

    return {
      stdout: Stream.fromQueue(stdout),
      stderr: Stream.fromQueue(stderr),
      stdin: Sink.forEach((data: Uint8Array) =>
        SandboxProcess.sendProcessInput({
          process: { pid },
          input: { stdin: Base64.encode(data) },
        }).pipe(inSandbox, Effect.mapError(failed), Effect.asVoid),
      ).pipe(
        Sink.mapEffect(() =>
          SandboxProcess.closeProcessStdin({ process: { pid } }).pipe(
            inSandbox,
            Effect.asVoid,
            Effect.catch((error) =>
              Deferred.isDone(exited).pipe(
                Effect.flatMap((done) => (done ? Effect.void : Effect.fail(failed(error)))),
              ),
            ),
          ),
        ),
      ),
      exit: Deferred.await(exited),
      cancel,
    };
  });

export const layer: Layer.Layer<
  ProcessEnv.ProcessEnv | CommandEnv.CommandEnv,
  never,
  SandboxProcess.EnvdOpContext
> = ProcessEnv.layerCommand.pipe(
  Layer.provideMerge(
    Layer.effect(
      ProcessEnv.ProcessEnv,
      Effect.context<SandboxProcess.EnvdOpContext>().pipe(
        Effect.map((context) => ({ spawn: spawn(context) })),
      ),
    ),
  ),
);
