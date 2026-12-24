import { Schema, Stream } from "effect";

import * as Extkits from "#/ExtensionKits.ts";
import { foldResponses } from "#/internal/fold.ts";
import * as StreamingSession from "#/StreamingSession.ts";
import * as Trajectory from "#/Trajectory.ts";

export type StreamingTrajectoryParts<Extkits extends Extkits.Any> =
  | Trajectory.TrajectoryParts<Extkits>
  | StreamingSession.StreamingResponsePart<Extkits["response"]>;

export type StreamingTrajectoryPartsEncoded =
  | Trajectory.TrajectoryPartsEncoded
  | StreamingSession.StreamingResponsePartEncoded;

export type StreamingTrajectoryPartsDecodingServices<Extkits extends Extkits.Any> =
  Trajectory.TrajectoryDecodingServices<Extkits>;

export type StreamingTrajectoryPartsEncodingServices<Extkits extends Extkits.Any> =
  Trajectory.TrajectoryEncodingServices<Extkits>;

export const StreamingTrajectoryParts = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  StreamingTrajectoryParts<Extkits>,
  StreamingTrajectoryPartsEncoded,
  StreamingTrajectoryPartsDecodingServices<Extkits>,
  StreamingTrajectoryPartsEncodingServices<Extkits>
> =>
  Schema.Union([
    Trajectory.TrajectoryParts(extkits),
    StreamingSession.StreamingResponsePart<Extkits["response"]>(extkits.response),
  ]) satisfies Schema.Codec<
    StreamingTrajectoryParts<Extkits>,
    StreamingTrajectoryPartsEncoded,
    StreamingTrajectoryPartsDecodingServices<Extkits>,
    StreamingTrajectoryPartsEncodingServices<Extkits>
  >;

export type StreamingTrajectory<Extkits extends Extkits.Any, E, R> = Stream.Stream<
  StreamingTrajectoryParts<Extkits>,
  E,
  R
>;

export const fold = <Extkits extends Extkits.Any, E, R>(
  stream: StreamingTrajectory<Extkits, E, R>,
): Trajectory.Trajectory<Extkits, E, R> => foldResponses(stream);
