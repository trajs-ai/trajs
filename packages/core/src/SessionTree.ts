import { Effect, Match, Option, Predicate } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface SessionTree<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends SessionFile.SessionFile<Extkits, E, R> {
  metadata: Session.SessionMetadata;
  forkFrom: Option.Option<SessionTree<Extkits, E, R>>;
  forkBy: ReadonlyArray<SessionTree<Extkits, E, R>>;
}

export const make = <Extkits extends ExtensionKits.Any, E, R>(
  trajectory: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
): Effect.Effect<SessionTree<Extkits, E | TrajectoryError, R>, E | TrajectoryError, R> =>
  Effect.gen(function* () {
    const metas = yield* trajectory.metas;
    const contentIndexes: Array<number> = [];
    const metasByUuid = new Map<string, Trajectory.TrajectoryPartMeta>();
    const boundaryByUuid = new Map<string, number>();
    const declarations: Array<Trajectory.SessionPartMeta> = [];
    const rootId = Trajectory.mainSessionId;
    // A metric naming no part belongs to every session the file states, so the
    // ids are stated before the parts that read them.
    const sessionIds = new Set([rootId]);

    // A metric measures content parts, so only a content part names a session;
    // a metric or a declaration it names measures nothing.
    const contentSessionIds = (uuid: string): ReadonlyArray<number> => {
      const meta = metasByUuid.get(uuid);

      return meta === undefined
        ? []
        : Match.value(meta).pipe(
            Match.tag("Response", (part) => [part.sessionId]),
            Match.tag("Event", (part) => [part.sessionId]),
            Match.tag("Metric", () => []),
            Match.tag("Session", () => []),
            Match.exhaustive,
          );
    };

    const sessionIdsFor = (uuid: string): ReadonlyArray<number> => {
      const meta = metasByUuid.get(uuid);

      // A reader may hold a file narrowed to some of its parts, so a part the
      // file leaves out owns no session.
      if (meta === undefined) return [];

      return Match.value(meta).pipe(
        Match.tag("Response", (part) => [part.sessionId]),
        Match.tag("Event", (part) => [part.sessionId]),
        Match.tag("Metric", (part) =>
          Attach.targetsOf(part.attach, [...sessionIds], (uuids) => [
            ...new Set(uuids.flatMap(contentSessionIds)),
          ]),
        ),
        Match.tag("Session", (part) =>
          Match.value(part.session).pipe(
            Match.tag("resume", (session) => sessionIdsFor(session.resume)),
            Match.tag("main", (session) => [session.id]),
            Match.tag("sub", (session) => [session.id]),
            Match.exhaustive,
          ),
        ),
        Match.exhaustive,
      );
    };

    for (let index = 0; index < metas.length; index++) {
      const meta = metas[index]!;
      metasByUuid.set(meta.uuid, meta);

      if (Predicate.isTagged(meta, "Session")) declarations.push(meta);
      else contentIndexes.push(index);

      boundaryByUuid.set(meta.uuid, contentIndexes.length);
    }

    const base = SessionFile.fromIndexes(trajectory, contentIndexes);
    const contentMetas = yield* base.metas;
    const metadataBySession = new Map<number, Session.SessionMetadata>();

    for (const declaration of declarations) {
      Match.value(declaration.session).pipe(
        Match.tag("main", "sub", (session) => {
          sessionIds.add(session.id);
          metadataBySession.set(
            session.id,
            new Session.SessionMetadata({
              sessionId: session.id,
              name: session.name,
              description: session.description,
            }),
          );
        }),
        Match.tag("resume", () => undefined),
        Match.exhaustive,
      );
    }

    const ownPositions = new Map<number, Array<number>>();

    for (const sessionId of sessionIds) ownPositions.set(sessionId, []);

    for (let position = 0; position < contentMetas.length; position++) {
      for (const sessionId of sessionIdsFor(contentMetas[position]!.uuid)) {
        ownPositions.get(sessionId)?.push(position);
      }
    }

    const parentBySession = new Map<number, { sessionId: number; boundary: number }>();

    for (const declaration of declarations) {
      Match.value(declaration.session).pipe(
        Match.tag("sub", (session) => {
          const [parent] = sessionIdsFor(session.fork);
          const boundary = boundaryByUuid.get(session.fork);

          // A fork may name a part or session the file no longer holds, so the
          // sub has no node to attach to. Its own parts are still there, so it
          // hangs off the root rather than leaving the tree.
          parentBySession.set(
            session.id,
            parent === undefined || boundary === undefined || !sessionIds.has(parent)
              ? { sessionId: rootId, boundary: 0 }
              : { sessionId: parent, boundary },
          );
        }),
        Match.tag("main", () => undefined),
        Match.tag("resume", () => undefined),
        Match.exhaustive,
      );
    }

    const effectivePositions = new Map<number, ReadonlyArray<number>>();

    const positionsFor = (sessionId: number): ReadonlyArray<number> => {
      const cached = effectivePositions.get(sessionId);

      if (cached !== undefined) return cached;

      const parent = parentBySession.get(sessionId);

      const inherited =
        parent === undefined
          ? []
          : positionsFor(parent.sessionId).filter((position) => position < parent.boundary);

      const positions = [...new Set([...inherited, ...ownPositions.get(sessionId)!])].sort(
        (left, right) => left - right,
      );

      effectivePositions.set(sessionId, positions);

      return positions;
    };

    const children = new Map<number, Array<number>>();

    for (const [sessionId, parent] of parentBySession) {
      const siblings = children.get(parent.sessionId);

      if (siblings === undefined) children.set(parent.sessionId, [sessionId]);
      else siblings.push(sessionId);
    }

    // A node states its forks, and a fork states the node it forked from, so the
    // build walks down from the root and each node exists before its forks.
    const build = (
      sessionId: number,
      forkFrom: Option.Option<SessionTree<Extkits, E | TrajectoryError, R>>,
    ): SessionTree<Extkits, E | TrajectoryError, R> => {
      const forkBy: Array<SessionTree<Extkits, E | TrajectoryError, R>> = [];

      const node: SessionTree<Extkits, E | TrajectoryError, R> = {
        ...SessionFile.fromIndexes(base, positionsFor(sessionId)),
        metadata: metadataBySession.get(sessionId) ?? new Session.SessionMetadata({ sessionId }),
        forkFrom,
        forkBy,
      };

      for (const childId of children.get(sessionId) ?? []) {
        forkBy.push(build(childId, Option.some(node)));
      }

      return node;
    };

    return build(rootId, Option.none());
  });

// A tree is read from its root, so walking it visits every session it holds.
export const sessions = <Extkits extends ExtensionKits.Any, E, R>(
  tree: SessionTree<Extkits, E, R>,
): ReadonlyArray<SessionTree<Extkits, E, R>> => [
  tree,
  ...tree.forkBy.flatMap((child) => sessions(child)),
];

export const findBySessionId: {
  (
    sessionId: number,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    tree: SessionTree<Extkits, E, R>,
  ) => Option.Option<SessionTree<Extkits, E, R>>;
  <Extkits extends ExtensionKits.Any, E, R>(
    tree: SessionTree<Extkits, E, R>,
    sessionId: number,
  ): Option.Option<SessionTree<Extkits, E, R>>;
} = dual(2, (tree, sessionId) =>
  Option.fromNullishOr(sessions(tree).find((node) => node.metadata.sessionId === sessionId)),
);
