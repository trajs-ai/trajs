import { Context, Effect, Formatter, Layer, Schema, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";
import type { Scope } from "effect/Scope";

import type * as ProcessEnv from "#/ProcessEnv.ts";

// A session draws on a window measured in character cells.
export interface Size {
  readonly columns: number;

  readonly rows: number;
}

// A session runs a command on a terminal, so a program that draws a screen
// reads the window it starts in.
export interface Command extends ProcessEnv.Command {
  readonly size?: Size | undefined;
}

export type Exit = ProcessEnv.Exit;

export interface PtyHandle {
  // A terminal joins the program's output into one stream, so its errors arrive
  // here as well.
  readonly output: Stream.Stream<Uint8Array, PtyError>;

  // A terminal echoes what is written to it, so the input returns on the output
  // stream. It has no end of file, so a program reads until it is sent the
  // end-of-transmission key. A write to a session that has ended is dropped,
  // since its exit is the result.
  readonly input: Sink.Sink<void, Uint8Array, never, PtyError>;

  readonly resize: (size: Size) => Effect.Effect<void, PtyError>;

  readonly exit: Effect.Effect<Exit, PtyError>;

  // A kill sends `SIGTERM` unless the caller names another signal, and waits
  // the stated time before it sends `SIGKILL`.
  readonly kill: (options?: ChildProcess.KillOptions) => Effect.Effect<void, PtyError>;
}

export interface Pty {
  // The session ends with the scope that opened it.
  readonly open: (command: Command) => Effect.Effect<PtyHandle, PtyError, Scope>;
}

export const Pty = Context.Service<Pty, Pty>("@trajs/env/Pty");

// The host could not give the session a terminal. A program that the terminal
// cannot start exits instead, so its absence is the session's exit.
export class PtyError extends Schema.TaggedError<PtyError, { readonly brand: unique symbol }>()(
  "PtyError",
  {
    program: Schema.String,
    cause: Schema.Defect(),
  },
) {
  static readonly failed = (program: string, cause: unknown) => new PtyError({ program, cause });

  override get message(): string {
    return `Terminal failed on '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

// A terminal belongs to the host, so its layer comes from a platform.
export const layer: Layer.Layer<Pty> = Layer.effect(Pty, Effect.die("Not implemented"));
