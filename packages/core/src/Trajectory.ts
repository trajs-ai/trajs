import { Array as Arr, Effect, HashMap, Match, Option, Schema, Stream } from "effect";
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

// A resume continues the part it names, so it states no session of its own.
export const ResumeSession = Schema.TaggedStruct("resume", {
  resume: UuidFromByte,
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

type SessionContent<Extkits extends ExtensionKits.Any> =
  | Session.ResponsePart<Extkits["toolkit"], Extkits["extra"]>
  | Session.EventPart<Extkits["event"]>;

// A session id, a part uuid, and a declaration uuid each name what the routing
// can resolve. A metric measures parts, so it reads the part uuids alone.
type RouteKey =
  | readonly ["session", number]
  | readonly ["part", string]
  | readonly ["declaration", string];

// A metric naming no part measures the trajectory, so the routing keeps the
// declarations it has read: they are the sessions such a metric belongs to.
type Routing = Readonly<{
  readonly owners: HashMap.HashMap<RouteKey, ReadonlyArray<SessionPartMeta>>;
  readonly declared: ReadonlyArray<SessionPartMeta>;
}>;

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

const declarationKey = (uuid: string): RouteKey => ["declaration", uuid];

// The sessions owning these parts, which a metric joins to belong to them.
//
// TODO: `internal/exchange.ts` resolves ownership with the same rule over
// session ids. Unifying the two moves this routing onto ids and looks the
// declaration up by session, which `SessionStreams` pairs with its stream.
const ownersOf = (routing: Routing, uuids: ReadonlyArray<string>): ReadonlyArray<SessionPartMeta> =>
  Arr.dedupe(
    Arr.flatMap(uuids, (uuid) =>
      Option.getOrElse(HashMap.get(routing.owners, partKey(uuid)), Arr.empty),
    ),
  );

// A resume names the point it continues, which is a part or a declaration.
const ownersNamed = (routing: Routing, uuid: string): ReadonlyArray<SessionPartMeta> =>
  Option.getOrElse(HashMap.get(routing.owners, partKey(uuid)), () =>
    Option.getOrElse(HashMap.get(routing.owners, declarationKey(uuid)), Arr.empty),
  );

// A declaration states its session in the fields the meta holds, so the meta is
// the declaration without the body.
const declarationMeta = (declaration: {
  readonly uuid: string;
  readonly session: MainSession | SubSession | ResumeSession;
}): SessionPartMeta =>
  SessionPartMeta.make({ uuid: declaration.uuid, session: declaration.session });

// A declaration states a session; it holds no part the session stated, so it only
// extends the routing.
const declare = (routing: Routing, declaration: SessionPartMeta): Effect.Effect<Routing> =>
  Match.value(declaration.session).pipe(
    Match.tag("main", "sub", (session) => {
      const owners: ReadonlyArray<SessionPartMeta> = [declaration];

      return Effect.succeed({
        owners: routing.owners.pipe(
          HashMap.set(sessionKey(session.id), owners),
          HashMap.set(declarationKey(declaration.uuid), owners),
        ),
        declared: [...routing.declared, declaration],
      });
    }),
    // A resume inherits every owner of the point it names, and states no session
    // of its own for an unattached metric to join.
    Match.tag("resume", (session) =>
      Effect.succeed({
        owners: HashMap.set(
          routing.owners,
          declarationKey(declaration.uuid),
          ownersNamed(routing, session.resume),
        ),
        declared: routing.declared,
      }),
    ),
    Match.exhaustive,
  );

const routeContent = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  part: SessionContent<Extkits>,
): RoutedEffect<Extkits> =>
  Effect.fromOption(HashMap.get(routing.owners, sessionKey(part.sessionId)), () =>
    TrajectoryError.sessionNotDeclared(part.sessionId),
  ).pipe(
    Effect.map(
      (owners) =>
        [
          { ...routing, owners: HashMap.set(routing.owners, partKey(part.uuid), owners) },
          Arr.map(owners, (owner): Routed<Extkits> => [owner, part]),
        ] as const,
    ),
  );

// A metric inherits the union of the owners of the parts it names, and naming
// none measures every session declared so far. It records nothing under its own
// uuid, since a metric is not a part another metric may measure.
const routeMetric = <Extkits extends ExtensionKits.Any>(
  routing: Routing,
  metric: Session.MetricPart<Extkits["metric"]>,
): RoutedEffect<Extkits> => {
  const owners = Attach.targetsOf(metric.attach, routing.declared, (uuids) =>
    ownersOf(routing, uuids),
  );

  return Effect.succeed([routing, Arr.map(owners, (owner): Routed<Extkits> => [owner, metric])]);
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
          (): Routing => ({
            owners: HashMap.empty<RouteKey, ReadonlyArray<SessionPartMeta>>(),
            declared: [],
          }),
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
