import { Effect, Match, Option, Predicate } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface SessionTree<
  Extkits extends Extkits.Any,
  E = never,
  R = never,
> extends SessionFile.SessionFile<Extkits, E, R> {
  metadata: Session.SessionMetadata;
  forkFrom: Option.Option<SessionTree<Extkits, E, R>>;
  forkBy: ReadonlyArray<SessionTree<Extkits, E, R>>;
}

export const make = <Extkits extends Extkits.Any, E, R>(
  trajectory: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
): Effect.Effect<SessionTree<Extkits, E | TrajectoryError, R>, E | TrajectoryError, R> =>
  Effect.gen(function* () {
    const metas = yield* trajectory.metas;
    const contentIndexes: Array<number> = [];
    const metasByUuid = new Map<string, Trajectory.TrajectoryPartMeta>();
    const boundaryByUuid = new Map<string, number>();
    const declarations: Array<Trajectory.SessionPartMeta> = [];
    const rootId = Trajectory.mainSessionId;

    const sessionIdsFor = (uuid: string): ReadonlyArray<number> => {
      const meta = metasByUuid.get(uuid)!;

      return Match.value(meta).pipe(
        Match.tag("Response", (part) => [part.sessionId]),
        Match.tag("Event", (part) => [part.sessionId]),
        Match.tag("Metric", (part) => [...new Set((part.attach ?? []).flatMap(sessionIdsFor))]),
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
    const sessionIds = new Set([rootId]);

    for (const declaration of declarations) {
      Match.value(declaration.session).pipe(
        Match.tag("main", (session) => sessionIds.add(session.id)),
        Match.tag("sub", (session) => sessionIds.add(session.id)),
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
          const [sessionId] = sessionIdsFor(session.fork);

          parentBySession.set(session.id, {
            sessionId,
            boundary: boundaryByUuid.get(session.fork)!,
          });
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

    const nodes = new Map<number, SessionTree<Extkits, E | TrajectoryError, R>>();
    const children = new Map<number, Array<SessionTree<Extkits, E | TrajectoryError, R>>>();

    for (const sessionId of sessionIds) {
      nodes.set(sessionId, {
        ...SessionFile.fromIndexes(base, positionsFor(sessionId)),
        metadata: new Session.SessionMetadata({ sessionId }),
        forkFrom: Option.none(),
        forkBy: [],
      });
      children.set(sessionId, []);
    }

    for (const [sessionId, parent] of parentBySession) {
      const child = nodes.get(sessionId)!;
      const parentNode = nodes.get(parent.sessionId)!;

      child.forkFrom = Option.some(parentNode);
      children.get(parent.sessionId)!.push(child);
    }

    for (const [sessionId, node] of nodes) {
      node.forkBy = children.get(sessionId)!;
    }

    return nodes.get(rootId)!;
  });

export const findBySessionId = <Extkits extends Extkits.Any, E, R>(
  _tree: SessionTree<Extkits, E, R>,
  _sessionId: number,
): Option.Option<SessionTree<Extkits, E, R>> => {
  throw new Error("Not implemented yet");
};
