import { Effect, type Option } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface SessionTree<Extkits extends Extkits.Any> extends SessionFile.SessionFile<Extkits> {
  metadata: Session.SessionMetadata;
  forkFrom: Option.Option<SessionTree<Extkits>>;
  forkBy: ReadonlyArray<SessionTree<Extkits>>;
}

export const make = <Extkits extends Extkits.Any>(
  trajectory: TrajectoryFile.TrajectoryFile<Extkits>,
): Effect.Effect<SessionTree<Extkits>> => {
  throw new Error("Not implemented yet");
};

export const findBySessionId = <Extkits extends Extkits.Any>(
  tree: SessionTree<Extkits>,
  sessionId: string,
): Option.Option<SessionTree<Extkits>> => {
  throw new Error("Not implemented yet");
};
