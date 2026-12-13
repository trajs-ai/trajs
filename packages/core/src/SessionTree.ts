import { Effect, Option, Predicate } from "effect";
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

type ForkPoint = { readonly sessionId: number; readonly boundary: number };

export const make = <Extkits extends ExtensionKits.Any, E, R>(
  trajectory: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
): Effect.Effect<SessionTree<Extkits, E | TrajectoryError, R>, E | TrajectoryError, R> =>
  Effect.gen(function* () {
    const metas = yield* trajectory.metas;
    const rootId = Trajectory.mainSessionId;
    const partIndexes: Array<number> = [];
    const metadataBySession = new Map<number, Session.SessionMetadata>();
    const ownPositions = new Map<number, Array<number>>([[rootId, []]]);
    const parentBySession = new Map<number, ForkPoint>();
    const forkPoints = new Map<string, ForkPoint | undefined>();

    // An unattached metric measures all sessions in the file, including later declarations.
    for (let index = 0; index < metas.length; index++) {
      const meta = metas[index]!;

      if (Predicate.isTagged(meta, "Session")) {
        forkPoints.set(meta.uuid, undefined);
        const { session } = meta;

        if (Predicate.isTagged(session, "resume")) {
          if (!metadataBySession.has(session.id))
            return yield* TrajectoryError.sessionNotDeclared(session.id);

          continue;
        }

        ownPositions.set(session.id, []);
        metadataBySession.set(
          session.id,
          new Session.SessionMetadata({
            sessionId: session.id,
            name: session.name,
            description: session.description,
          }),
        );
      } else {
        partIndexes.push(index);
        forkPoints.set(
          meta.uuid,
          Predicate.isTagged(meta, "Metric")
            ? undefined
            : { sessionId: meta.sessionId, boundary: partIndexes.length },
        );
      }
    }

    const contentSessionId = (uuid: string) => forkPoints.get(uuid)?.sessionId;
    let position = 0;

    for (const meta of metas) {
      if (Predicate.isTagged(meta, "Session")) {
        if (!Predicate.isTagged(meta.session, "sub")) continue;
        const { id, fork } = meta.session;
        const parent = forkPoints.get(fork);

        if (forkPoints.has(fork) && (parent === undefined || parent.boundary > position))
          return yield* TrajectoryError.sessionNotDeclared(id, fork);

        // A filtered file can omit the parent or fork point without removing the child.
        parentBySession.set(
          id,
          parent !== undefined && ownPositions.has(parent.sessionId)
            ? parent
            : { sessionId: rootId, boundary: 0 },
        );
        continue;
      }

      if (Predicate.isTagged(meta, "Metric")) {
        const owners = Attach.targetsOf(meta.attach, ownPositions.keys(), contentSessionId);

        for (const sessionId of owners) ownPositions.get(sessionId)?.push(position);
      } else {
        ownPositions.get(meta.sessionId)?.push(position);
      }

      position++;
    }

    const base = SessionFile.fromIndexes(trajectory, partIndexes);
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
