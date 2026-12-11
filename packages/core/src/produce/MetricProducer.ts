import type { Stream } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Metric from "#/Metric.ts";
import type * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import type { ProduceError } from "./ProduceError.ts";

// A producer reads one kind of part and emits one metric. The parts need nothing,
// so `R` is only what the producer adds, and their error only passes through.
type Reads<Part, Result, R = never> = <ETrajectory>(
  source: Stream.Stream<Part, TrajectoryError | ETrajectory>,
) => Stream.Stream<Result, ProduceError | TrajectoryError | ETrajectory, R>;

// `attach` names the parts the metric was derived from.
export type MetricResult<Extkits extends ExtensionKits.Any> = MetricExtensionKit.Metrics<
  Extkits["metric"]
> &
  Metric.MetricAttach;

export type MetricProducer<Extkits extends ExtensionKits.Any, R = never> = Reads<
  Trajectory.TrajectoryPart<Extkits>,
  MetricResult<Extkits>,
  R
>;

export type MetricProducerOf<
  Extkits extends ExtensionKits.Any,
  Ext extends MetricExtension.Any,
  R = never,
> = Reads<Trajectory.TrajectoryPart<Extkits>, Metric.Metric<Ext> & Metric.MetricAttach, R>;

export type SessionMetricProducer<Extkits extends ExtensionKits.Any, R = never> = Reads<
  Session.SessionParts<Extkits>,
  MetricResult<Extkits>,
  R
>;

export type SessionMetricProducerOf<
  Extkits extends ExtensionKits.Any,
  Ext extends MetricExtension.Any,
  R = never,
> = Reads<Session.SessionParts<Extkits>, Metric.Metric<Ext> & Metric.MetricAttach, R>;
