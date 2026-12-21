import { Effect, Sink, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import { advance } from "#/internal/prompt.ts";
import * as Prompt from "#/Prompt.ts";
import type * as SessionParts from "#/SessionParts.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export type SessionStream<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  SessionParts.SessionParts<Extkits>,
  E,
  R
>;

export type UnknownSessionStream<E = never, R = never> = SessionStream<ExtensionKits.Empty, E, R>;

// Retypes only: nothing is decoded, so a payload keeps whatever the writer produced.
// Declarations in `extkits` win over `self`'s on a shared tag.
export const withKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
  ) => SessionStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
    extkits: Kits,
  ): SessionStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
    _extkits: Kits,
  ): SessionStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
  ) => SessionStream<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
    extkits: Kits,
  ): SessionStream<Kits, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionStream<Extkits, E, R>,
    _extkits: Kits,
  ): SessionStream<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const toPrompt = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: SessionStream<Extkits, E, R>,
): Effect.Effect<Prompt.Prompt, TrajectoryError | E, R> =>
  Stream.runFoldEffect(stream, () => Prompt.empty, advance);

export const promptSink = <Extkits extends ExtensionKits.Any>(): Sink.Sink<
  Prompt.Prompt,
  SessionParts.SessionParts<Extkits>,
  never,
  TrajectoryError
> => Sink.reduceEffect(() => Prompt.empty, advance);
