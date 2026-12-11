import { ExtensionKits, type MetricExtensionKit } from "@trajs/core";
import type { ExtensionKits as Extkits } from "@trajs/core/ExtensionKits";
import type { MetricProducer } from "@trajs/core/produce";
import { Effect, Effectable, Stream } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const MetricPluginTypeId = "~trajs/harness/MetricPlugin";

// The empty kits stand in for the ones a plugin does not produce.
type Produced<Produce extends MetricExtensionKit.Any> = Extkits<
  typeof ExtensionKits.empty.toolkit,
  typeof ExtensionKits.empty.event,
  Produce,
  typeof ExtensionKits.empty.extra
>;

// A session part carries the values of the kits its reader declares.
type SessionView<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
> = ExtensionKits.Merge<[Consume, Produced<Produce>]>;

// A producer sees no metric part, so its output never flows back as its input,
// and it answers only with the metrics of its own produce kit.
export type MapMetric<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = MetricProducer.MetricProducer<SessionView<Consume, Produce>, Produced<Produce>, R>;

// An author writes the producer as an effect, because measuring may need
// services, which yielding the plugin binds.
type MapMetricEffect<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> = Effect.Effect<MapMetric<Consume, Produce, R>, PluginError, R>;

// A plugin holds the producer its author wrote, and yields it with the services
// it needs bound, so the requirements of building it are the requirements of
// yielding it.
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
      // The services the producer needs are bound here, so measuring needs
      // nothing once the plugin is yielded.
      Effect.map(
        ([map, context]) =>
          (source) =>
            Stream.provideContext(map(source), context),
      ),
    );
  }
}

export type Any = MetricPlugin<string, string, MetricExtensionKit.Any, ExtensionKits.Any, any>;

// A plugin declares the metric kit it produces, and the kit it reads only when
// it reads one, so a declaration names `consume` only when it consumes something.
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
