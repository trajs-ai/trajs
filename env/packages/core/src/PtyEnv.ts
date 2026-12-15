import { Context, Effect, Formatter, Layer, Schema, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";
import type { Scope } from "effect/Scope";

import type * as ProcessEnv from "#/ProcessEnv.ts";

export interface Size {
  readonly columns: number;

  readonly rows: number;
}

export interface Command extends ProcessEnv.Command {
  readonly size?: Size | undefined;
}

export type Exit = ProcessEnv.Exit;

export interface PtyHandle {
  readonly output: Stream.Stream<Uint8Array, PtyError>;

  readonly input: Sink.Sink<void, Uint8Array, never, PtyError>;

  readonly resize: (size: Size) => Effect.Effect<void, PtyError>;

  readonly exit: Effect.Effect<Exit, PtyError>;

  readonly kill: (options?: ChildProcess.KillOptions) => Effect.Effect<void, PtyError>;
}

export interface Pty {
  readonly open: (command: Command) => Effect.Effect<PtyHandle, PtyError, Scope>;
}

export const Pty = Context.Service<Pty, Pty>("@trajs/env/Pty");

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

export const layer: Layer.Layer<Pty> = Layer.effect(Pty, Effect.die("Not implemented"));
