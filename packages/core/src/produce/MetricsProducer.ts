import type { Stream } from "effect";

import type * as Extkits from "#/Extkits.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

import type { ProduceError } from "./ProduceError.ts";

export interface MetricsProducer<Extkits extends Extkits.Any> {}

export const run = <Extkits extends Extkits.Any, E, R>(
  trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
): Stream.Stream<MetricExtkit.Metrics<Extkits["metricExtkit"]>, E | ProduceError, R> => {
  throw new Error("Not implemented yet");
};
