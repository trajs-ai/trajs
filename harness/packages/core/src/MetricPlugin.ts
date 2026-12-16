import {
  type MetricExtensionKit,
  type ProduceError,
  type Trajectory,
  type TrajectoryError,
} from "@trajs/core";
import type { MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const MetricPluginTypeId = "~trajs/harness/MetricPlugin";

export type MapMetric<Produce extends MetricExtensionKit.Any, R = never> = (
  stream: Trajectory.UnknownTrajectoryStream<ProduceError, R>,
) => Stream.Stream<MetricProducerKit.MetricResult<Produce>, ProduceError | TrajectoryError, R>;

export class MetricPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends MetricExtensionKit.Any,
  R = never,
> extends Effectable.Class<MapMetric<Produce>, PluginError, R> {
  readonly [MetricPluginTypeId]: typeof MetricPluginTypeId = MetricPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly mapMetric: MapMetric<Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly mapMetric: MapMetric<Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.mapMetric = options.mapMetric;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<MapMetric<Produce>, PluginError, R> {
    const { mapMetric } = this;

    return Effect.context<R>().pipe(
      Effect.map((context) => (source) => Stream.provideContext(mapMetric(source), context)),
    );
  }
}

export type Any = MetricPlugin<string, string, MetricExtensionKit.Any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Produce extends MetricExtensionKit.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly mapMetric: MapMetric<Produce, RHandler>;
  },
): MetricPlugin<Pkg, Id, Produce, RHandler> =>
  new MetricPlugin({
    packageName,
    id,
    produce,
    mapMetric: options.mapMetric,
  });
