import {
  Bytes,
  Context,
  Effect,
  FileSystem as EffectFileSystem,
  Formatter,
  Layer,
  Schema,
  Sink,
  Stream,
} from "effect";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Scope } from "effect/Scope";

import * as FileSystemEnv from "#/FileSystemEnv.ts";

// A program reads the window of its pty and lays its output out to fit it.
export interface Pty {
  readonly columns: number;
  readonly rows: number;
}

export interface Command {
  readonly program: string;

  readonly args?: ReadonlyArray<string> | undefined;

  // A relative directory resolves against the terminal's working directory.
  readonly directory?: string | undefined;

  // The variables are added to the terminal's own environment.
  readonly environment?: Readonly<Record<string, string>> | undefined;

  // Without a pty the program gets pipes, which keep its output streams apart.
  // A pty is one device carrying one stream, so a program under one reports
  // everything on `stdout` and leaves `stderr` empty.
  readonly pty?: Pty | undefined;
}

// A process ends on its own with a code, or a signal ends it.
export type Exit = ChildProcessSpawner.ExitStatus;

// The handle of a running program, whether pipes or a terminal device carry its
// bytes.
export interface Process {
  // A stream reports the bytes once, and a second run reports none.
  readonly stdout: Stream.Stream<Uint8Array, TerminalError>;

  readonly stderr: Stream.Stream<Uint8Array, TerminalError>;

  // Input ends when the stream written to this sink ends, so a program that
  // reads to the end of its input ends with it.
  readonly stdin: Sink.Sink<void, Uint8Array, never, TerminalError>;

  readonly exit: Effect.Effect<Exit, TerminalError>;

  // A kill sends `SIGTERM` unless the caller names another signal, and waits
  // the stated time before it sends `SIGKILL`.
  readonly kill: (options?: ChildProcess.KillOptions) => Effect.Effect<void, TerminalError>;
}

export interface Terminal {
  // The process ends with the scope that spawned it.
  readonly spawn: (command: Command) => Effect.Effect<Process, TerminalError, Scope>;
}

export const Terminal = Context.Service<Terminal, Terminal>("@trajs/env/Terminal");

// A host runs the terminal and carries a file system, so its layer provides both.
export const layer: Layer.Layer<
  Terminal | FileSystemEnv.FileSystem,
  never,
  EffectFileSystem.FileSystem
> = Layer.merge(Layer.effect(Terminal, Effect.die("Not implemented")), FileSystemEnv.layer);

export class TerminalNotFound extends Schema.TaggedError<
  TerminalNotFound,
  { readonly brand: unique symbol }
>()("TerminalNotFound", {
  program: Schema.String,
}) {
  override get message(): string {
    return `No such command: '${this.program}'`;
  }
}

export class TerminalPermissionDenied extends Schema.TaggedError<
  TerminalPermissionDenied,
  { readonly brand: unique symbol }
>()("TerminalPermissionDenied", {
  program: Schema.String,
}) {
  override get message(): string {
    return `Permission denied: '${this.program}'`;
  }
}

// The host the terminal lives on could not be reached.
export class TerminalUnavailable extends Schema.TaggedError<
  TerminalUnavailable,
  { readonly brand: unique symbol }
>()("TerminalUnavailable", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Terminal unavailable for '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

// The terminal failed for a reason the abstraction does not name.
export class TerminalFailed extends Schema.TaggedError<
  TerminalFailed,
  { readonly brand: unique symbol }
>()("TerminalFailed", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Terminal failed on '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export const TerminalErrorReason = Schema.Union([
  TerminalNotFound,
  TerminalPermissionDenied,
  TerminalUnavailable,
  TerminalFailed,
]);

export type TerminalErrorReason = typeof TerminalErrorReason.Type;

export class TerminalError extends Schema.TaggedError<
  TerminalError,
  { readonly brand: unique symbol }
>()("TerminalError", {
  reason: TerminalErrorReason,
}) {
  static readonly notFound = (program: string) =>
    new TerminalError({ reason: new TerminalNotFound({ program }) });

  static readonly permissionDenied = (program: string) =>
    new TerminalError({ reason: new TerminalPermissionDenied({ program }) });

  static readonly unavailable = (program: string, cause: unknown) =>
    new TerminalError({ reason: new TerminalUnavailable({ program, cause }) });

  static readonly failed = (program: string, cause: unknown) =>
    new TerminalError({ reason: new TerminalFailed({ program, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

// What a command that ran to its end produced. A non-zero code is a result and
// not a failure, because the program ran and reported how it ended.
export interface Result {
  readonly stdout: Uint8Array;
  readonly stderr: Uint8Array;
  readonly exit: Exit;
}

// A whole command, for a caller that waits for it and holds all of its output.
// The command gets no input, so a program that reads to the end of it ends.
export const run = (command: Command): Effect.Effect<Result, TerminalError, Terminal> =>
  Terminal.use((terminal) => terminal.spawn(command)).pipe(
    Effect.flatMap((process) =>
      Effect.all(
        {
          stdout: process.stdout.pipe(Stream.runCollect),
          stderr: process.stderr.pipe(Stream.runCollect),
          input: Stream.run(Stream.empty, process.stdin),
          exit: process.exit,
        },
        // A full pipe stalls the program while a stream is not being read.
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
