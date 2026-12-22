import { Effect, Iterable, Match, Predicate, Schema, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import { Uuid } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([
    SessionExtension.MainSession(SessionExtensionKit.empty),
    SessionExtension.SubSession(SessionExtensionKit.empty),
    SessionExtension.ResumeSession(SessionExtensionKit.empty),
  ]),
});

export type SessionPartMeta = Schema.Schema.Type<typeof SessionPartMeta>;

export type SessionPartMetaEncoded = Schema.Codec.Encoded<typeof SessionPartMeta>;

export interface SessionPartBody {
  readonly toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
}

export type SessionPartBodyEncoded = SessionPartBody;

export const SessionPartBody = (): Schema.Struct<{
  readonly toolkitPatch: Schema.optional<typeof ToolExtensionKit.ToolkitRepresentationPatch>;
}> =>
  Schema.Struct({
    toolkitPatch: Schema.optional(ToolExtensionKit.ToolkitRepresentationPatch),
  });

export type SessionPart = SessionPartMeta & SessionPartBody;

export type SessionPartEncoded = SessionPartMetaEncoded & SessionPartBodyEncoded;

export const SessionPart = (): Schema.Struct<
  typeof SessionPartMeta.fields & {
    readonly toolkitPatch: Schema.optional<typeof ToolExtensionKit.ToolkitRepresentationPatch>;
  }
> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...SessionPartBody().fields,
  });

export type TrajectoryParts<Extkits extends ExtensionKits.Any> =
  | Session.SessionParts<Extkits>
  | SessionPart;

export type TrajectoryPartsEncoded = Session.SessionPartsEncoded | SessionPartEncoded;

export type TrajectoryDecodingServices<Extkits extends ExtensionKits.Any> =
  Session.SessionPartsDecodingServices<Extkits>;

export type TrajectoryEncodingServices<Extkits extends ExtensionKits.Any> =
  Session.SessionPartsEncodingServices<Extkits>;

export const TrajectoryParts = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  TrajectoryParts<Extkits>,
  TrajectoryPartsEncoded,
  TrajectoryDecodingServices<Extkits>,
  TrajectoryEncodingServices<Extkits>
> =>
  // SAFETY: the union's encoded types widen to the shared encoded model, matching its decoded type.
  Schema.Union([Session.SessionParts(extkits), SessionPart()]) as Schema.Codec<
    TrajectoryParts<Extkits>,
    TrajectoryPartsEncoded,
    TrajectoryDecodingServices<Extkits>,
    TrajectoryEncodingServices<Extkits>
  >;

export const TrajectoryPartMeta = Schema.Union([Session.SessionPartMetas, SessionPartMeta]);

export type TrajectoryPartMeta = Schema.Schema.Type<typeof TrajectoryPartMeta>;

export type TrajectoryArray<Extkits extends ExtensionKits.Any> = ReadonlyArray<
  TrajectoryParts<Extkits>
>;

export type Trajectory<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  TrajectoryParts<Extkits>,
  E,
  R
>;

export type UnknownTrajectory<E = never, R = never> = Trajectory<ExtensionKits.Empty, E, R>;

export type SessionStreams<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  readonly [SessionPartMeta, Session.Session<Extkits, E, R>],
  E,
  R
>;

export interface SessionsOptions {
  readonly bufferSize?: number;
}

type Route<Extkits extends ExtensionKits.Any> = (
  part: TrajectoryParts<Extkits>,
) => Effect.Effect<
  Iterable<readonly [SessionPartMeta, Session.SessionParts<Extkits>]>,
  TrajectoryError
>;

const makeRoute = <Extkits extends ExtensionKits.Any>(): Route<Extkits> => {
  const declared = new Map<number, SessionPartMeta>();
  const content = new Map<string, SessionPartMeta>();
  const ownerOf = (uuid: string) => content.get(uuid);

  return Match.type<TrajectoryParts<Extkits>>().pipe(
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

      declared.set(session.id, SessionPartMeta.make({ uuid, session }));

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
    self: Trajectory<Extkits, E, R>,
  ) => SessionStreams<Extkits, TrajectoryError | E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
    options?: SessionsOptions,
  ): SessionStreams<Extkits, TrajectoryError | E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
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
    self: Trajectory<Extkits, E, R>,
  ) => Trajectory<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
    extkits: Kits,
  ): Trajectory<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
    _extkits: Kits,
  ): Trajectory<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
  ) => Trajectory<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
    extkits: Kits,
  ): Trajectory<Kits, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Trajectory<Extkits, E, R>,
    _extkits: Kits,
  ): Trajectory<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);
