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

export interface PtyEnv {
  readonly open: (command: Command) => Effect.Effect<PtyHandle, PtyError, Scope>;
}

export const PtyEnv = Context.Service<PtyEnv, PtyEnv>("@trajs/env/PtyEnv");

export class PtyUnavailable extends Schema.TaggedError<
  PtyUnavailable,
  { readonly brand: unique symbol }
>()("PtyUnavailable", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Terminal unavailable for '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export class PtyFailed extends Schema.TaggedError<PtyFailed, { readonly brand: unique symbol }>()(
  "PtyFailed",
  {
    program: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Terminal failed on '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export const PtyErrorReason = Schema.Union([PtyUnavailable, PtyFailed]);

export type PtyErrorReason = typeof PtyErrorReason.Type;

export class PtyError extends Schema.TaggedError<PtyError, { readonly brand: unique symbol }>()(
  "PtyError",
  {
    reason: PtyErrorReason,
  },
) {
  static readonly unavailable = (program: string, cause: unknown) =>
    new PtyError({ reason: new PtyUnavailable({ program, cause }) });

  static readonly failed = (program: string, cause: unknown) =>
    new PtyError({ reason: new PtyFailed({ program, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

export const layer: Layer.Layer<PtyEnv> = Layer.effect(PtyEnv, Effect.die("Not implemented"));
