import { Schema, type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import type { ProduceError } from "./ProduceError.ts";

export class MetricProducerMetadata extends Schema.Class<
  MetricProducerMetadata,
  { readonly brand: unique symbol }
>("MetricProducerMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

// A producer reads a stream of one kind of part and emits one metric; the
// parts' own error passes on to what it emits, so a producer only adds its own.
type Reads<A, B, R = never> = <ETrajectory>(
  source: Stream.Stream<A, TrajectoryError | ETrajectory, never>,
) => Stream.Stream<B, ProduceError | TrajectoryError | ETrajectory, R>;

// `attach` names the parts the metric was derived from.
export type MetricResult<Extkits extends Extkits.Any> = MetricExtkit.Metrics<
  Extkits["metricExtkit"]
> &
  Metric.MetricAttach;

export type MetricProducer<Extkits extends Extkits.Any, R = never> = Reads<
  Trajectory.TrajectoryPart<Extkits>,
  MetricResult<Extkits>,
  R
>;

export type MetricProducerOf<
  Extkits extends Extkits.Any,
  Ext extends MetricExt.Any,
  R = never,
> = Reads<Trajectory.TrajectoryPart<Extkits>, Metric.Metric<Ext> & Metric.MetricAttach, R>;

export type SessionMetricProducer<Extkits extends Extkits.Any, R = never> = Reads<
  Session.SessionParts<Extkits>,
  MetricResult<Extkits>,
  R
>;

export type SessionMetricProducerOf<
  Extkits extends Extkits.Any,
  Ext extends MetricExt.Any,
  R = never,
> = Reads<Session.SessionParts<Extkits>, Metric.Metric<Ext> & Metric.MetricAttach, R>;
