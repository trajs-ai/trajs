import { Data } from "effect";

export type TrajectoryErrorReason = never;

export class TrajectoryError extends Data.TaggedError("TrajectoryError")<{
  reason: TrajectoryErrorReason;
}> {}
