import { Effect, Match, Predicate, Schema, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Attach from "#/internal/attach.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const mainSessionId = 0;

// The body states the toolkit the session wrote with, so a reader decodes a
// trajectory without an outside copy of the tools.
export const MainSession = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type MainSession = Schema.Schema.Type<typeof MainSession>;

export type MainSessionEncoded = Schema.Codec.Encoded<typeof MainSession>;

export const SubSession = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type SubSession = Schema.Schema.Type<typeof SubSession>;

export type SubSessionEncoded = Schema.Codec.Encoded<typeof SubSession>;

export const ResumeSession = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([MainSession, SubSession, ResumeSession]),
});

export type SessionPartMeta = Schema.Schema.Type<typeof SessionPartMeta>;

export type SessionPartMetaEncoded = Schema.Codec.Encoded<typeof SessionPartMeta>;

export const SessionPartBody = <ExtraExtkit extends ExtraExtensionKit.Any>(extra: ExtraExtkit) =>
  Schema.Struct({
    toolkitPatch: Schema.optional(Toolkit.ToolkitRepresentationPatch),
    extra: Extra.fields(extra, "session"),
  });

export type SessionPartBody<ExtraExtkit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPartBody<ExtraExtkit>>
>;

export type SessionPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionPartBody<ExtraExtensionKit.Any>>
>;

const sessionPart = <Kit extends ExtraExtensionKit.Any>(extra: Kit) =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...SessionPartBody(extra).fields,
  });

export const SessionPart = <Kit extends ExtraExtensionKit.Any>(extra: Kit) => sessionPart(extra);

export type SessionPart<Kit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof sessionPart<Kit>>
>;

export type SessionPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof sessionPart<ExtraExtensionKit.Any>>
>;

export const TrajectoryPart = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  Schema.Union([Session.SessionParts(extkits), sessionPart<Extkits["extra"]>(extkits.extra)]);

export type TrajectoryPart<Extkits extends ExtensionKits.Any> = Schema.Schema.Type<
  ReturnType<typeof TrajectoryPart<Extkits>>
>;

export const TrajectoryPartMeta = Schema.Union([Session.SessionPartMetas, SessionPartMeta]);

export type TrajectoryPartMeta = Schema.Schema.Type<typeof TrajectoryPartMeta>;

export type TrajectoryStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> = Stream.Stream<TrajectoryPart<Extkits>, TrajectoryError | E, R>;

export type TrajectoryArray<Extkits extends ExtensionKits.Any> = ReadonlyArray<
  TrajectoryPart<Extkits>
>;

export type SessionStreams<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  readonly [SessionPartMeta, Session.SessionStream<Extkits, E, R>],
  TrajectoryError | E,
  R
>;

// `groupByKey` holds 4096 parts per session by default.
export interface SessionsOptions {
  readonly bufferSize?: number;
}

type Routing = {
  readonly declared: Map<number, SessionPartMeta>;
  readonly content: Map<string, SessionPartMeta>;
};

type Routed<Extkits extends ExtensionKits.Any> = readonly [
  SessionPartMeta,
  Session.SessionParts<Extkits>,
];

const route = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  part: TrajectoryPart<Extkits>,
): Effect.Effect<readonly [Routing, ReadonlyArray<Routed<Extkits>>], TrajectoryError> =>
  Match.value(part).pipe(
    Match.tag("Session", ({ uuid, session }) => {
      if (Predicate.isTagged(session, "resume") && !routing.declared.has(session.id))
        return Effect.fail(TrajectoryError.sessionNotDeclared(session.id));

      if (Predicate.isTagged(session, "sub") && !routing.content.has(session.fork))
        return Effect.fail(TrajectoryError.sessionNotDeclared(session.id, session.fork));

      if (!Predicate.isTagged(session, "resume")) {
        routing.declared.set(session.id, SessionPartMeta.make({ uuid, session }));
      }

      return Effect.succeed([routing, []] as const);
    }),
    Match.tag("Response", "Event", (part) => {
      const owner = routing.declared.get(part.sessionId);

      if (owner === undefined)
        return Effect.fail(TrajectoryError.sessionNotDeclared(part.sessionId));

      routing.content.set(part.uuid, owner);

      return Effect.succeed([routing, [[owner, part]]] as const);
    }),
    Match.tag("Metric", (part) => {
      const owners = Attach.targetsOf(part.attach, routing.declared.values(), (uuid) =>
        routing.content.get(uuid),
      );

      return Effect.succeed([
        routing,
        Array.from(owners, (owner) => [owner, part] as const),
      ] as const);
    }),
    Match.exhaustive,
  );

// A session stream is filled by a queue `groupByKey` writes to, so a reader
// drains each session it takes while it reads this stream. A session left
// undrained stalls the trajectory once the queue is full.
export const sessions: {
  (
    options?: SessionsOptions,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
  ) => SessionStreams<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    options?: SessionsOptions,
  ): SessionStreams<Extkits, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryStream<Extkits, E, R>,
    options?: SessionsOptions,
  ): SessionStreams<Extkits, E, R> =>
    self.pipe(
      Stream.mapAccumEffect((): Routing => ({ declared: new Map(), content: new Map() }), route),
      Stream.groupByKey(([declaration]) => declaration, options),
      Stream.map(
        ([declaration, parts]) =>
          [declaration, parts.pipe(Stream.map(([, part]) => part))] as const,
      ),
    ),
);
