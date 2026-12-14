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
// It writes metrics alone, so `Produce` names a metric kit while `Consume` names
// the whole kit a part carries.
type Reads<Part, Result, R = never> = <ETrajectory>(
  source: Stream.Stream<Part, TrajectoryError | ETrajectory>,
) => Stream.Stream<Result, ProduceError | TrajectoryError | ETrajectory, R>;

// `attach` names the parts the metric was derived from.
export type MetricResult<Produce extends MetricExtensionKit.Any> =
  MetricExtensionKit.Metrics<Produce> & Metric.MetricAttach;

export type MetricProducer<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = Reads<Trajectory.TrajectoryPart<Consume>, MetricResult<Produce>, R>;

export type MetricProducerOf<
  Consume extends ExtensionKits.Any,
  Ext extends MetricExtension.Any,
  R = never,
> = Reads<Trajectory.TrajectoryPart<Consume>, Metric.Metric<Ext> & Metric.MetricAttach, R>;

export type SessionMetricProducer<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = Reads<Session.SessionParts<Consume>, MetricResult<Produce>, R>;

export type SessionMetricProducerOf<
  Consume extends ExtensionKits.Any,
  Ext extends MetricExtension.Any,
  R = never,
> = Reads<Session.SessionParts<Consume>, Metric.Metric<Ext> & Metric.MetricAttach, R>;
