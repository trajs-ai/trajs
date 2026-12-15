import {
  ExtensionKits,
  type MetricExtensionKit,
  type ProduceError,
  Trajectory,
  type TrajectoryError,
} from "@trajs/core";
import type { MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const MetricPluginTypeId = "~trajs/harness/MetricPlugin";

type Produced<Produce extends MetricExtensionKit.Any> = ExtensionKits.FromMetric<Produce>;

type SessionView<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
> = ExtensionKits.Merge<[Consume, Produced<Produce>]>;

// A plugin maps a trajectory to the metrics it declares; `R` is what the map
// adds, and `asEffect` binds it.
export type MapMetric<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = (
  stream: Trajectory.TrajectoryStream<SessionView<Consume, Produce>, ProduceError, R>,
) => Stream.Stream<MetricProducerKit.MetricResult<Produce>, ProduceError | TrajectoryError, R>;

type MapMetricEffect<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = Effect.Effect<MapMetric<Consume, Produce, R>, PluginError, R>;

export class MetricPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends MetricExtensionKit.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  R = never,
> extends Effectable.Class<MapMetric<Consume, Produce>, PluginError, R> {
  readonly [MetricPluginTypeId]: typeof MetricPluginTypeId = MetricPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly consume: Consume;
  readonly mapMetric: MapMetricEffect<Consume, Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly consume: Consume;
    readonly mapMetric: MapMetricEffect<Consume, Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.consume = options.consume;
    this.mapMetric = options.mapMetric;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<MapMetric<Consume, Produce>, PluginError, R> {
    const { mapMetric } = this;

    return Effect.all([mapMetric, Effect.context<R>()]).pipe(
      // The producer's services are bound here, so a yielded plugin's metric
      // needs nothing.
      Effect.map(
        ([map, context]) =>
          (source) =>
            Stream.provideContext(map(source), context),
      ),
    );
  }
}

export type Any = MetricPlugin<string, string, MetricExtensionKit.Any, ExtensionKits.Any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Produce extends MetricExtensionKit.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly consume?: Consume;
    readonly mapMetric: MapMetricEffect<Consume, Produce, RHandler>;
  },
): MetricPlugin<Pkg, Id, Produce, Consume, RHandler> =>
  new MetricPlugin({
    packageName,
    id,
    produce,
    // SAFETY: an omitted consume kit merges no key, so the empty kit stands in
    // for any `Consume` a declaration leaves out.
    consume: (options.consume ?? ExtensionKits.empty) as Consume,
    mapMetric: options.mapMetric,
  });
