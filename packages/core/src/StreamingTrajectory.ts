import { Schema, Stream } from "effect";

import type * as ExtKits from "#/ExtensionKits.ts";
import { foldResponses } from "#/internal/fold.ts";
import * as StreamingSession from "#/StreamingSession.ts";
import * as Trajectory from "#/Trajectory.ts";

export type StreamingTrajectoryParts<Extkits extends ExtKits.Any> =
  | StreamingSession.StreamingSessionParts<Extkits>
  | Trajectory.SessionPart<Extkits["session"]>;

export type StreamingTrajectoryPartsEncoded =
  | StreamingSession.StreamingSessionPartsEncoded
  | Trajectory.SessionPartEncoded;

export type StreamingTrajectoryPartsDecodingServices<Extkits extends ExtKits.Any> =
  Trajectory.TrajectoryDecodingServices<Extkits>;

export type StreamingTrajectoryPartsEncodingServices<Extkits extends ExtKits.Any> =
  Trajectory.TrajectoryEncodingServices<Extkits>;

export const StreamingTrajectoryParts = <Extkits extends ExtKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  StreamingTrajectoryParts<Extkits>,
  StreamingTrajectoryPartsEncoded,
  StreamingTrajectoryPartsDecodingServices<Extkits>,
  StreamingTrajectoryPartsEncodingServices<Extkits>
> =>
  Schema.Union([
    StreamingSession.StreamingSessionParts(extkits),
    Trajectory.SessionPart<Extkits["session"]>(extkits),
  ]) satisfies Schema.Codec<
    StreamingTrajectoryParts<Extkits>,
    StreamingTrajectoryPartsEncoded,
    StreamingTrajectoryPartsDecodingServices<Extkits>,
    StreamingTrajectoryPartsEncodingServices<Extkits>
  >;

export type StreamingTrajectory<Extkits extends ExtKits.Any, E = never, R = never> = Stream.Stream<
  StreamingTrajectoryParts<Extkits>,
  E,
  R
>;

export const fold = <Extkits extends ExtKits.Any, E, R>(
  stream: StreamingTrajectory<Extkits, E, R>,
): Trajectory.Trajectory<Extkits, E, R> => foldResponses(stream);
