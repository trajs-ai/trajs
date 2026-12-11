import { Array as Arr, Effect, HashMap, Match, Option, Schema, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Extra from "#/internal/extra.ts";
import { Uuid, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const mainSessionId = 0;

export const MainSessionMeta = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type MainSessionMeta = Schema.Schema.Type<typeof MainSessionMeta>;

export type MainSessionMetaEncoded = Schema.Codec.Encoded<typeof MainSessionMeta>;

export const MainSession = Schema.Struct({
  ...MainSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type MainSession = Schema.Schema.Type<typeof MainSession>;

export type MainSessionEncoded = Schema.Codec.Encoded<typeof MainSession>;

export const SubSessionMeta = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
});

export type SubSessionMeta = Schema.Schema.Type<typeof SubSessionMeta>;

export type SubSessionMetaEncoded = Schema.Codec.Encoded<typeof SubSessionMeta>;

export const SubSession = Schema.Struct({
  ...SubSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type SubSession = Schema.Schema.Type<typeof SubSession>;

export type SubSessionEncoded = Schema.Codec.Encoded<typeof SubSession>;

export const ResumeSessionMeta = Schema.TaggedStruct("resume", {
  resume: UuidFromByte,
});

export type ResumeSessionMeta = Schema.Schema.Type<typeof ResumeSessionMeta>;

export type ResumeSessionMetaEncoded = Schema.Codec.Encoded<typeof ResumeSessionMeta>;

export const ResumeSession = Schema.Struct({
  ...ResumeSessionMeta.fields,
  toolkitPatch: Toolkit.ToolkitRepresentationPatch,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: Uuid,
  session: Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]),
});

export type SessionPartMeta = Schema.Schema.Type<typeof SessionPartMeta>;

export type SessionPartMetaEncoded = Schema.Codec.Encoded<typeof SessionPartMeta>;

export const SessionPartBody = <ExtraExtkit extends ExtraExtensionKit.Any>(
  extraExtensionKit: ExtraExtkit,
) =>
  Schema.Struct({
    session: Schema.Union([MainSession, SubSession, ResumeSession]),
    extra: Extra.fields(extraExtensionKit, "session"),
  });

export type SessionPartBody<ExtraExtkit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPartBody<ExtraExtkit>>
>;

export type SessionPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionPartBody<ExtraExtensionKit.Any>>
>;

const sessionPart = <Kit extends ExtraExtensionKit.Any>(extraExtensionKit: Kit) =>
  Schema.TaggedStruct("Session", {
    uuid: Uuid,
    ...SessionPartBody(extraExtensionKit).fields,
  });

export const SessionPart = <Kit extends ExtraExtensionKit.Any>(extraExtensionKit: Kit) =>
  sessionPart(extraExtensionKit);

export type SessionPart<Kit extends ExtraExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof sessionPart<Kit>>
>;

export type SessionPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof sessionPart<ExtraExtensionKit.Any>>
>;

export const TrajectoryPart = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  Schema.Union([
    Session.SessionParts(extkits),
    sessionPart<Extkits["extraExtensionKit"]>(extkits.extraExtensionKit),
  ]);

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

type SessionContent<Extkits extends ExtensionKits.Any> =
  | Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtensionKit"]>
  | Session.EventPart<Extkits["eventExtensionKit"]>;

// A session's identity is the meta of its declaration, not the declared body.
// The meta states the same fields without the toolkit patch.
const declarationMeta = (declaration: {
  readonly uuid: string;
  readonly session: MainSession | SubSession | ResumeSession;
}): SessionPartMeta =>
  SessionPartMeta.make({
    uuid: declaration.uuid,
    session: Match.value(declaration.session).pipe(
      Match.tag("main", (session) =>
        MainSessionMeta.make({
          id: session.id,
          name: session.name,
          description: session.description,
        }),
      ),
      Match.tag("sub", (session) =>
        SubSessionMeta.make({
          id: session.id,
          fork: session.fork,
          name: session.name,
          description: session.description,
        }),
      ),
      Match.tag("resume", (session) => ResumeSessionMeta.make({ resume: session.resume })),
      Match.exhaustive,
    ),
  });

// Session ids and part uuids share one table, so a part resolves to every
// session that owns it. A metric that names several parts joins all of them.
type RouteKey = readonly ["session", number] | readonly ["part", string];

type Routing = HashMap.HashMap<RouteKey, ReadonlyArray<SessionPartMeta>>;

// A part together with a session that owns it, ready to be grouped.
type Routed<Extkits extends ExtensionKits.Any> = readonly [
  SessionPartMeta,
  Session.SessionParts<Extkits>,
];

type RoutedEffect<Extkits extends ExtensionKits.Any> = Effect.Effect<
  readonly [Routing, ReadonlyArray<Routed<Extkits>>],
  TrajectoryError
>;

const sessionKey = (sessionId: number): RouteKey => ["session", sessionId];

const partKey = (uuid: string): RouteKey => ["part", uuid];

const ownersOf = (routing: Routing, uuids: ReadonlyArray<string>): ReadonlyArray<SessionPartMeta> =>
  Arr.dedupe(
    Arr.flatMap(uuids, (uuid) => Option.getOrElse(HashMap.get(routing, partKey(uuid)), Arr.empty)),
  );

// A declaration states a session; it holds no part the session stated, so it only
// extends the routing.
const declare = (routing: Routing, declaration: SessionPartMeta): Effect.Effect<Routing> =>
  Match.value(declaration.session).pipe(
    Match.tag("main", "sub", (session) => {
      const owners: ReadonlyArray<SessionPartMeta> = [declaration];

      return Effect.succeed(
        routing.pipe(
          HashMap.set(sessionKey(session.id), owners),
          HashMap.set(partKey(declaration.uuid), owners),
        ),
      );
    }),
    // A resume inherits every owner of the part it names.
    Match.tag("resume", (session) =>
      Effect.succeed(
        HashMap.set(routing, partKey(declaration.uuid), ownersOf(routing, [session.resume])),
      ),
    ),
    Match.exhaustive,
  );

const routeContent = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  part: SessionContent<Extkits>,
): RoutedEffect<Extkits> =>
  Effect.fromOption(HashMap.get(routing, sessionKey(part.sessionId)), () =>
    TrajectoryError.sessionNotDeclared(part.sessionId),
  ).pipe(
    Effect.map(
      (owners) =>
        [
          HashMap.set(routing, partKey(part.uuid), owners),
          Arr.map(owners, (owner): Routed<Extkits> => [owner, part]),
        ] as const,
    ),
  );

// A metric inherits the union of the owners of its attached parts. Saving those
// owners under its UUID supports metrics that attach to earlier metrics.
const routeMetric = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  metric: Session.MetricPart<Extkits["metricExtensionKit"]>,
): RoutedEffect<Extkits> => {
  const owners = ownersOf(routing, metric.attach ?? []);

  return Effect.succeed([
    HashMap.set(routing, partKey(metric.uuid), owners),
    Arr.map(owners, (owner): Routed<Extkits> => [owner, metric]),
  ] as const);
};

const route = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  part: TrajectoryPart<Extkits>,
): RoutedEffect<Extkits> =>
  Match.value(part).pipe(
    Match.tag("Session", (declaration) =>
      declare(routing, declarationMeta(declaration)).pipe(
        Effect.map((next) => [next, []] as const),
      ),
    ),
    Match.tag("Response", (part) => routeContent(routing, part)),
    Match.tag("Event", (part) => routeContent(routing, part)),
    Match.tag("Metric", (part) => routeMetric(routing, part)),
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
    Stream.suspend(() =>
      self.pipe(
        Stream.mapAccumEffect(
          () => HashMap.empty<RouteKey, ReadonlyArray<SessionPartMeta>>(),
          route,
        ),
        Stream.groupByKey(([declaration]) => declaration, options),
        Stream.map(
          ([declaration, parts]) =>
            [declaration, parts.pipe(Stream.map(([, part]) => part))] as const,
        ),
      ),
    ),
);
