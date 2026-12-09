import { type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import type { ProduceError } from "./ProduceError.ts";

// A producer declares only the requirements it adds; the trajectory's own
// error and requirements are carried by `run`, which is where they are known.
export type MetricProducer<Extkits extends Extkits.Any, R = never> = (
  trajectory: Trajectory.TrajectoryStream<Extkits>,
) => Stream.Stream<
  MetricExtkit.Metrics<Extkits["metricExtkit"]> & Metric.MetricAttach,
  ProduceError | TrajectoryError,
  R
>;

export type MetricProducerOf<Extkits extends Extkits.Any, Ext extends MetricExt.Any, R = never> = (
  trajectory: Trajectory.TrajectoryStream<Extkits>,
) => Stream.Stream<Metric.Metric<Ext> & Metric.MetricAttach, ProduceError | TrajectoryError, R>;

// The `SessionStream` counterpart of `MetricProducer`.
export type SessionMetricProducer<Extkits extends Extkits.Any, R = never> = (
  session: Session.SessionStream<Extkits>,
) => Stream.Stream<
  MetricExtkit.Metrics<Extkits["metricExtkit"]> & Metric.MetricAttach,
  ProduceError | TrajectoryError,
  R
>;

export type SessionMetricProducerOf<
  Extkits extends Extkits.Any,
  Ext extends MetricExt.Any,
  R = never,
> = (
  session: Session.SessionStream<Extkits>,
) => Stream.Stream<Metric.Metric<Ext> & Metric.MetricAttach, ProduceError | TrajectoryError, R>;
