import { Effect, Iterable, Match, Predicate, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import type * as SessionParts from "#/SessionParts.ts";
import type * as SessionStream from "#/SessionStream.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";

export type TrajectoryStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> = Stream.Stream<TrajectoryParts.TrajectoryParts<Extkits>, E, R>;

export type UnknownTrajectoryStream<E = never, R = never> = TrajectoryStream<
  ExtensionKits.Empty,
  E,
  R
>;

export type SessionStreams<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  readonly [TrajectoryParts.SessionPartMeta, SessionStream.SessionStream<Extkits, E, R>],
  E,
  R
>;

export interface SessionsOptions {
  readonly bufferSize?: number;
}

type Route<Extkits extends ExtensionKits.Any> = (
  part: TrajectoryParts.TrajectoryParts<Extkits>,
) => Effect.Effect<
  Iterable<readonly [TrajectoryParts.SessionPartMeta, SessionParts.SessionParts<Extkits>]>,
  TrajectoryError
>;

const makeRoute = <Extkits extends ExtensionKits.Any>(): Route<Extkits> => {
  const declared = new Map<number, TrajectoryParts.SessionPartMeta>();
  const content = new Map<string, TrajectoryParts.SessionPartMeta>();
  const ownerOf = (uuid: string) => content.get(uuid);

  return Match.type<TrajectoryParts.TrajectoryParts<Extkits>>().pipe(
    Match.tag("Session", ({ uuid, session }) => {
      if (Predicate.isTagged(session, "resume")) {
        return declared.has(session.id)
          ? Effect.succeed([])
          : Effect.fail(TrajectoryError.sessionNotDeclared(session.id));
      }

      if (declared.has(session.id))
        return Effect.fail(TrajectoryError.sessionAlreadyDeclared(session.id));

      if (Predicate.isTagged(session, "sub") && !content.has(session.fork))
        return Effect.fail(TrajectoryError.sessionNotDeclared(session.id, session.fork));

      declared.set(session.id, TrajectoryParts.SessionPartMeta.make({ uuid, session }));

      return Effect.succeed([]);
    }),
    Match.when(Attach.isContent, (part) => {
      const owner = declared.get(part.sessionId);

      if (owner === undefined)
        return Effect.fail(TrajectoryError.sessionNotDeclared(part.sessionId));

      content.set(part.uuid, owner);

      return Effect.succeed([[owner, part] as const]);
    }),
    Match.tag("Metric", (part) => {
      const owners = Attach.targetsOf(part.attach, declared.values(), ownerOf);

      return Effect.succeed(Iterable.map(owners, (owner) => [owner, part] as const));
    }),
    Match.exhaustive,
  );
};

export const sessionStreams: {
  (
    options?: SessionsOptions,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
  ) => SessionStreams<Extkits, TrajectoryError | E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    options?: SessionsOptions,
  ): SessionStreams<Extkits, TrajectoryError | E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    options?: SessionsOptions,
  ): SessionStreams<Extkits, TrajectoryError | E, R> =>
    Stream.suspend(() =>
      self.pipe(
        Stream.mapEffect(makeRoute<Extkits>()),
        Stream.flattenIterable,
        Stream.groupBy(Effect.succeed, options),
      ),
    ),
);

// Retypes only: nothing is decoded, so a payload keeps whatever the writer produced.
// Declarations in `extkits` win over `self`'s on a shared tag.
export const withKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
  ) => TrajectoryStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    extkits: Kits,
  ): TrajectoryStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    _extkits: Kits,
  ): TrajectoryStream<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
  ) => TrajectoryStream<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    extkits: Kits,
  ): TrajectoryStream<Kits, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    _extkits: Kits,
  ): TrajectoryStream<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);
