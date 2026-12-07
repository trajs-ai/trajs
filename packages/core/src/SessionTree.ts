import { Effect, type Option } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

export interface SessionTree<Extkits extends Extkits.Any> extends Session.SessionFile<Extkits> {
  metadata: Session.SessionMetadata;
  forkFrom: Option.Option<SessionTree<Extkits>>;
  forkBy: ReadonlyArray<SessionTree<Extkits>>;
}

export const make = <Extkits extends Extkits.Any>(
  trajectory: Trajectory.TrajectoryFile<Extkits>,
): Effect.Effect<SessionTree<Extkits>> => {
  throw new Error("Not implemented yet");
};

export const findBySessionId = <Extkits extends Extkits.Any>(
  tree: SessionTree<Extkits>,
  sessionId: string,
): Option.Option<SessionTree<Extkits>> => {
  throw new Error("Not implemented yet");
};
