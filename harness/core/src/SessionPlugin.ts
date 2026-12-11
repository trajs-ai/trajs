import {
  type ExtensionKits,
  type Session,
  SessionFile,
  type Trajectory,
  type TrajectoryError,
  type TrajectoryFile,
} from "@trajs/core";
import { Effect, Predicate } from "effect";

import * as Plugin from "#/Plugin.ts";
import type { PluginError } from "#/PluginError.ts";

export const SessionPluginTypeId = "~trajs/harness/SessionPlugin";

// Reading the view decodes the parts it holds, so it fails with
// `TrajectoryError`, which a plugin already reports as part of `PluginError`.
export type OnResponse<Extkits extends ExtensionKits.Any> = (
  session: SessionFile.SessionFile<Extkits, TrajectoryError>,
  turn: ReadonlyArray<Session.SessionParts<Extkits>>,
) => Effect.Effect<ReadonlyArray<Session.SessionParts<Extkits>>, PluginError>;

// A declaration names or forks a session without stating what the session did,
// so a session face holds only the parts a session states.
const isSessionPart = <Extkits extends ExtensionKits.Any>(
  part: Trajectory.TrajectoryPart<Extkits>,
): part is Session.SessionParts<Extkits> => !Predicate.isTagged(part, "Session");

const toSessionFile = <Extkits extends ExtensionKits.Any, E, R>(
  trajectory: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
): Effect.Effect<SessionFile.SessionFile<Extkits, E | TrajectoryError, R>, E, R> =>
  trajectory.length.pipe(
    // Every position, because `fromIndexes` drops the declarations and keeps
    // the trajectory order of the parts a session states.
    Effect.map((length) =>
      SessionFile.fromIndexes(
        trajectory,
        Array.from({ length }, (_, index) => index),
      ),
    ),
  );

const adapt =
  <Extkits extends ExtensionKits.Any>(
    onResponse: OnResponse<Extkits>,
  ): Plugin.OnResponse<Extkits> =>
  (trajectory, turn) =>
    toSessionFile(trajectory).pipe(
      Effect.flatMap((session) => onResponse(session, turn.filter(isSessionPart))),
    );

// The extra brand marks the session face, which the plugin type alone does not.
export class SessionPlugin<
  Pkg extends string,
  Id extends string,
  Extkits extends ExtensionKits.Any,
  R = never,
> extends Plugin.Plugin<Pkg, Id, Extkits, R> {
  readonly [SessionPluginTypeId]: typeof SessionPluginTypeId = SessionPluginTypeId;
}

export const make = <
  const Pkg extends string,
  const Id extends string,
  Extkits extends ExtensionKits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  extkits: Extkits,
  options: {
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, RHandler>;
  } = {},
): SessionPlugin<Pkg, Id, Extkits, RHandler> =>
  new SessionPlugin<Pkg, Id, Extkits, RHandler>({
    packageName,
    id,
    extkits,
    onResponse: options.onResponse?.pipe(Effect.map(adapt<Extkits>)),
  });
