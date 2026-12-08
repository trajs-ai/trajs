import type { Stream } from "effect";

import type * as Extkits from "#/Extkits.ts";
import type * as MetricExtkit from "#/MetricExtkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

export type MetricProducer<MetricExtkit extends MetricExtkit.Any, E> = (
  trajectory: Trajectory.SourceStream<Extkits.Any>,
) => Stream.Stream<MetricExtkit.Metrics<MetricExtkit>, E>;
