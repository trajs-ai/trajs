import type { Stream } from "effect";

import type * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Session from "#/Session.ts";
import type * as Trajectory from "#/Trajectory.ts";

import type { ProduceError } from "./ProduceError.ts";

export type MetricProducer<
  Extkits extends Extkits.Any,
  Tag extends keyof MetricExtkit.Exts<Extkits["metricExtkit"]>,
  E,
  R,
  R2,
> = (
  trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
) => Stream.Stream<
  Metric.Metric<MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag]>,
  E | ProduceError,
  R | R2
>;

export type MetricSessionProducer<
  Extkits extends Extkits.Any,
  Tag extends keyof MetricExtkit.Exts<Extkits["metricExtkit"]>,
  E,
  R,
  R2,
> = (
  session: Session.SessionStream<Extkits, E, R>,
) => Stream.Stream<
  Metric.Metric<MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag]>,
  E | ProduceError,
  R | R2
>;
