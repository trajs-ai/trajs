import { Data, type Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import * as MetricProducer from "./MetricProducer.ts";
import type { ProduceError } from "./ProduceError.ts";

export class MetricProducerKit<Extkits extends Extkits.Any, R = never> extends Data.Class<{
  readonly extkits: Extkits;
  readonly producers: ReadonlyArray<MetricProducer.MetricProducer<Extkits, R>>;
  readonly sessionProducers: ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits, R>>;
}> {}

export type Any = MetricProducerKit<Extkits.Any, any>;

export const make = <Extkits extends Extkits.Any>(extkits: Extkits): MetricProducerKit<Extkits> =>
  new MetricProducerKit<Extkits, never>({ extkits, producers: [], sessionProducers: [] });

export const register =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.MetricProducerOf<
      Extkits,
      MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag],
      RProducer
    >,
  ) =>
  <RKit>(kit: MetricProducerKit<Extkits, RKit>): MetricProducerKit<Extkits, RKit | RProducer> => {
    throw new Error("Not implemented");
  };

export const registerSession =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.SessionMetricProducerOf<
      Extkits,
      MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag],
      RProducer
    >,
  ) =>
  <RKit>(kit: MetricProducerKit<Extkits, RKit>): MetricProducerKit<Extkits, RKit | RProducer> => {
    throw new Error("Not implemented");
  };

export const run =
  <Extkits extends Extkits.Any, R>({ producers }: MetricProducerKit<Extkits, R>) =>
  <ETrajectory, RTrajectory>(
    trajectory: Trajectory.TrajectoryStream<Extkits, ETrajectory, RTrajectory>,
  ): Stream.Stream<
    MetricExtkit.Metrics<Extkits["metricExtkit"]> & Metric.MetricAttach,
    ProduceError | TrajectoryError | ETrajectory,
    R | RTrajectory
  > => {
    throw new Error("Not implemented");
  };
