import { Effect, Iterable, Match, Predicate, Schema, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import { Uuid } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import type * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

const sessionMetaOf = <SessionExtkit extends SessionExtensionKit.Any>(
  session: SessionExtension.Session<SessionExtkit>,
): SessionExtension.SessionMeta =>
  Match.valueTags(session, {
    main: ({ extensions: _extensions, ...meta }) => meta,
    sub: ({ extensions: _extensions, ...meta }) => meta,
    resume: ({ extensions: _extensions, ...meta }) => meta,
  });

export type SessionPartMeta = Readonly<{
  _tag: "Session";
  uuid: string;
  session: SessionExtension.SessionMeta;
}>;

export type SessionPartMetaEncoded = Readonly<{
  _tag: "Session";
  uuid: string;
  session: SessionExtension.SessionMetaEncoded;
}>;

export const SessionPartMeta: Schema.TaggedStruct<
  "Session",
  {
    readonly uuid: typeof Uuid;
    readonly session: typeof SessionExtension.SessionMeta;
  }
> = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: SessionExtension.SessionMeta,
}) satisfies Schema.Codec<SessionPartMeta, SessionPartMetaEncoded>;

export type SessionPartBody<SessionExtkit extends SessionExtensionKit.Any> =
  | Readonly<{
      _tag: "new";
      extensions: SessionExtension.Extensions<SessionExtkit>;
      toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
    }>
  | Readonly<{
      _tag: "resume";
      extensions?: SessionExtension.Extensions<SessionExtkit> | undefined;
      toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
    }>;

export type SessionPartBodyEncoded =
  | Readonly<{
      _tag: "new";
      extensions: SessionExtension.ExtensionsEncoded;
      toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
    }>
  | Readonly<{
      _tag: "resume";
      extensions?: SessionExtension.ExtensionsEncoded | undefined;
      toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
    }>;

export const SessionPartBody = <SessionExtkit extends SessionExtensionKit.Any>({
  session,
}: Readonly<{
  session: SessionExtkit;
}>): Schema.Codec<
  SessionPartBody<SessionExtkit>,
  SessionPartBodyEncoded,
  SessionExtension.SessionDecodingServices<SessionExtkit>,
  SessionExtension.SessionEncodingServices<SessionExtkit>
> => {
  const extensions = SessionExtension.Extensions(session);

  return Schema.Union([
    Schema.TaggedStruct("new", {
      extensions,
      toolkitPatch: Schema.optional(ToolExtensionKit.ToolkitRepresentationPatch),
    }),
    Schema.TaggedStruct("resume", {
      extensions: Schema.optional(extensions),
      toolkitPatch: Schema.optional(ToolExtensionKit.ToolkitRepresentationPatch),
    }),
  ]) satisfies Schema.Codec<
    SessionPartBody<SessionExtkit>,
    SessionPartBodyEncoded,
    SessionExtension.SessionDecodingServices<SessionExtkit>,
    SessionExtension.SessionEncodingServices<SessionExtkit>
  >;
};

export type SessionPart<SessionExtkit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "Session";
  uuid: string;
  session: SessionExtension.Session<SessionExtkit>;
  toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
}>;

export type SessionPartEncoded = Readonly<{
  _tag: "Session";
  uuid: string;
  session: SessionExtension.SessionEncoded;
  toolkitPatch?: ToolExtensionKit.ToolkitRepresentationPatch | undefined;
}>;

type SessionPartFields<SessionExtkit extends SessionExtensionKit.Any> = Omit<
  typeof SessionPartMeta.fields,
  "session"
> & {
  readonly session: Schema.Codec<
    SessionExtension.Session<SessionExtkit>,
    SessionExtension.SessionEncoded,
    SessionExtension.SessionDecodingServices<SessionExtkit>,
    SessionExtension.SessionEncodingServices<SessionExtkit>
  >;
  readonly toolkitPatch: Schema.optional<typeof ToolExtensionKit.ToolkitRepresentationPatch>;
};

export const SessionPart = <SessionExtkit extends SessionExtensionKit.Any>({
  session,
}: Readonly<{
  session: SessionExtkit;
}>): Schema.Struct<SessionPartFields<SessionExtkit>> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    session: SessionExtension.Session(session),
    toolkitPatch: Schema.optional(ToolExtensionKit.ToolkitRepresentationPatch),
  }) satisfies Schema.Codec<
    SessionPart<SessionExtkit>,
    SessionPartEncoded,
    SessionExtension.SessionDecodingServices<SessionExtkit>,
    SessionExtension.SessionEncodingServices<SessionExtkit>
  >;

export type TrajectoryParts<Extkits extends ExtensionKits.Any> =
  | Session.SessionParts<Extkits>
  | SessionPart<Extkits["session"]>;

export type TrajectoryPartsEncoded = Session.SessionPartsEncoded | SessionPartEncoded;

export type TrajectoryDecodingServices<Extkits extends ExtensionKits.Any> =
  | Session.SessionPartsDecodingServices<Extkits>
  | SessionExtension.SessionDecodingServices<Extkits["session"]>;

export type TrajectoryEncodingServices<Extkits extends ExtensionKits.Any> =
  | Session.SessionPartsEncodingServices<Extkits>
  | SessionExtension.SessionEncodingServices<Extkits["session"]>;

export const TrajectoryParts = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  TrajectoryParts<Extkits>,
  TrajectoryPartsEncoded,
  TrajectoryDecodingServices<Extkits>,
  TrajectoryEncodingServices<Extkits>
> =>
  // SAFETY: the union's encoded types widen to the shared encoded model, matching its decoded type.
  Schema.Union([
    Session.SessionParts(extkits),
    SessionPart<Extkits["session"]>({ session: extkits.session }),
  ]) as Schema.Codec<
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

      declared.set(session.id, SessionPartMeta.make({ uuid, session: sessionMetaOf(session) }));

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
