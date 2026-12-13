import { Bytes, Context, Effect, Formatter, Layer, Match, Schema, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Scope } from "effect/Scope";

export interface Command {
  readonly program: string;

  readonly args?: ReadonlyArray<string> | undefined;

  // A relative directory resolves against the process host's working directory.
  readonly directory?: string | undefined;

  // The variables are added to the process host's environment.
  readonly environment?: Readonly<Record<string, string>> | undefined;
}

export type Exit = ChildProcessSpawner.ExitStatus;

export interface ProcessHandle {
  // A stream reports the bytes once, and a second run reports none.
  readonly stdout: Stream.Stream<Uint8Array, ProcessError>;

  readonly stderr: Stream.Stream<Uint8Array, ProcessError>;

  // Input ends when the stream written to this sink ends, so a program that
  // reads to the end of its input ends with it.
  readonly stdin: Sink.Sink<void, Uint8Array, never, ProcessError>;

  readonly exit: Effect.Effect<Exit, ProcessError>;

  // A kill sends `SIGTERM` unless the caller names another signal, and waits
  // the stated time before it sends `SIGKILL`.
  readonly kill: (options?: ChildProcess.KillOptions) => Effect.Effect<void, ProcessError>;
}

export interface Process {
  // The process ends with the scope that spawned it.
  readonly spawn: (command: Command) => Effect.Effect<ProcessHandle, ProcessError, Scope>;
}

export const Process = Context.Service<Process, Process>("@trajs/env/Process");

export class ProcessNotFound extends Schema.TaggedError<
  ProcessNotFound,
  { readonly brand: unique symbol }
>()("ProcessNotFound", {
  program: Schema.String,
}) {
  override get message(): string {
    return `No such command: '${this.program}'`;
  }
}

export class ProcessPermissionDenied extends Schema.TaggedError<
  ProcessPermissionDenied,
  { readonly brand: unique symbol }
>()("ProcessPermissionDenied", {
  program: Schema.String,
}) {
  override get message(): string {
    return `Permission denied: '${this.program}'`;
  }
}

export class ProcessUnavailable extends Schema.TaggedError<
  ProcessUnavailable,
  { readonly brand: unique symbol }
>()("ProcessUnavailable", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Process host unavailable for '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export class ProcessFailed extends Schema.TaggedError<
  ProcessFailed,
  { readonly brand: unique symbol }
>()("ProcessFailed", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Process failed on '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export const ProcessErrorReason = Schema.Union([
  ProcessNotFound,
  ProcessPermissionDenied,
  ProcessUnavailable,
  ProcessFailed,
]);

export type ProcessErrorReason = typeof ProcessErrorReason.Type;

export class ProcessError extends Schema.TaggedError<
  ProcessError,
  { readonly brand: unique symbol }
>()("ProcessError", {
  reason: ProcessErrorReason,
}) {
  static readonly notFound = (program: string) =>
    new ProcessError({ reason: new ProcessNotFound({ program }) });

  static readonly permissionDenied = (program: string) =>
    new ProcessError({ reason: new ProcessPermissionDenied({ program }) });

  static readonly unavailable = (program: string, cause: unknown) =>
    new ProcessError({ reason: new ProcessUnavailable({ program, cause }) });

  static readonly failed = (program: string, cause: unknown) =>
    new ProcessError({ reason: new ProcessFailed({ program, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

const errorOf = (program: string, error: PlatformError): ProcessError =>
  Match.value(error.reason).pipe(
    Match.tag("NotFound", () => ProcessError.notFound(program)),
    Match.tag("PermissionDenied", () => ProcessError.permissionDenied(program)),
    Match.orElse(() => ProcessError.failed(program, error)),
  );

export const layer: Layer.Layer<Process, never, ChildProcessSpawner.ChildProcessSpawner> =
  Layer.effect(
    Process,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

      return {
        spawn: (command) => {
          const failed = (error: PlatformError) => errorOf(command.program, error);

          const child = ChildProcess.make(command.program, [...(command.args ?? [])], {
            cwd: command.directory,
            env: command.environment,
            extendEnv: true,
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
          });

          return spawner.spawn(child).pipe(
            Effect.mapError(failed),
            Effect.map((handle) => ({
              stdout: handle.stdout.pipe(Stream.mapError(failed)),
              stderr: handle.stderr.pipe(Stream.mapError(failed)),
              stdin: handle.stdin.pipe(
                // A program that exits before its input ends closes the pipe, so a
                // write to it fails. The exit is the result, so the write is dropped.
                Sink.orElse(() => Sink.drain),
                Sink.mapError(failed),
              ),
              exit: handle.exitStatus.pipe(Effect.mapError(failed)),
              kill: (options) => handle.kill(options).pipe(Effect.mapError(failed)),
            })),
          );
        },
      };
    }),
  );

// What a command that ran to its end produced. A non-zero code is a result and
// not a failure, because the program ran and reported how it ended.
export interface Result {
  readonly stdout: Uint8Array;
  readonly stderr: Uint8Array;
  readonly exit: Exit;
}

// A whole command, for a caller that waits for it and holds all of its output.
// The command gets no input, so a program that reads to the end of it ends.
export const run = (command: Command): Effect.Effect<Result, ProcessError, Process> =>
  Process.use((process) => process.spawn(command)).pipe(
    Effect.flatMap((process) =>
      Effect.all(
        {
          stdout: process.stdout.pipe(Stream.runCollect),
          stderr: process.stderr.pipe(Stream.runCollect),
          input: Stream.run(Stream.empty, process.stdin),
          exit: process.exit,
        },
        { concurrency: "unbounded" },
      ),
    ),
    Effect.map(({ stdout, stderr, exit }) => ({
      stdout: Bytes.concat(stdout),
      stderr: Bytes.concat(stderr),
      exit,
    })),
    Effect.scoped,
  );
