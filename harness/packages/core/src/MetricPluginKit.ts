import { MetricExtensionKit } from "@trajs/core";
import { Effect, Effectable, Stream } from "effect";
import { dual } from "effect/Function";

import * as MetricPlugin from "#/MetricPlugin.ts";

export type Any = MetricPluginKit<MetricExtensionKit.Any, any>;

type MergedPluginProduce<Plugins extends ReadonlyArray<MetricPlugin.Any>> =
  MetricExtensionKit.Merged<{
    readonly [Index in keyof Plugins]: MetricPlugin.ProduceOf<Plugins[Index]>;
  }>;

type Producing = { readonly produce: MetricExtensionKit.Any };

type MergedProduce<Entries extends ReadonlyArray<Producing>> = MetricExtensionKit.Merged<{
  readonly [Index in keyof Entries]: Entries[Index]["produce"];
}>;

type RequirementOfKit<Kit> =
  Kit extends MetricPluginKit<MetricExtensionKit.Any, infer R> ? R : never;

type MergedRequirement<Kits extends ReadonlyArray<Any>> = RequirementOfKit<Kits[number]>;

export class MetricPluginKit<
  Produce extends MetricExtensionKit.Any = MetricExtensionKit.Empty,
  R = never,
> extends Effectable.Class<
  MetricPlugin.MetricProducer<MetricExtensionKit.Any>,
  MetricPlugin.MetricError,
  R
> {
  readonly produce: Produce;
  readonly plugins: ReadonlyArray<MetricPlugin.Any>;

  constructor(produce: Produce, plugins: ReadonlyArray<MetricPlugin.Any> = []) {
    super();

    this.produce = produce;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    MetricPlugin.MetricProducer<MetricExtensionKit.Any>,
    MetricPlugin.MetricError,
    R
  > {
    const { plugins } = this;

    return Effect.forEach(plugins, (plugin) =>
      // SAFETY: every registered plugin's requirements are part of this kit's `R`.
      (
        plugin as {
          asEffect(): Effect.Effect<MetricPlugin.AnyMetricProducer, MetricPlugin.MetricError, R>;
        }
      ).asEffect(),
    ).pipe(Effect.map(mergeProducers));
  }
}

const mergeProducers =
  (producers: ReadonlyArray<MetricPlugin.AnyMetricProducer>): MetricPlugin.AnyMetricProducer =>
  (stream) => {
    if (producers.length === 0) return Stream.empty;

    if (producers.length === 1) return producers[0](stream);

    return Effect.gen(function* () {
      const copies = yield* stream.pipe(Stream.broadcastN({ n: producers.length, capacity: 16 }));

      const metrics = copies.map((copy, index) =>
        copy.pipe(
          Stream.toPull,
          Effect.map((pull) => Stream.fromPull(Effect.succeed(pull))),
          Effect.map(producers[index]),
          Stream.unwrap,
        ),
      );

      return Stream.mergeAll(metrics, { concurrency: "unbounded" });
    }).pipe(Stream.unwrap);
  };

const makeKit = <Produce extends MetricExtensionKit.Any, R>(
  produce: MetricExtensionKit.Any,
  plugins: ReadonlyArray<MetricPlugin.Any>,
): MetricPluginKit<Produce, R> =>
  // SAFETY: callers derive `Produce` and `R` from the registered `plugins`.
  new MetricPluginKit<Produce, R>(produce as Produce, plugins);

export const make = <const Plugins extends ReadonlyArray<MetricPlugin.Any>>(
  ...plugins: Plugins
): MetricPluginKit<MergedPluginProduce<Plugins>, MetricPlugin.RequirementOf<Plugins[number]>> =>
  makeKit<MergedPluginProduce<Plugins>, MetricPlugin.RequirementOf<Plugins[number]>>(
    MetricExtensionKit.merge(...plugins.map((plugin) => plugin.produce)),
    plugins,
  );

export const empty: MetricPluginKit<MetricExtensionKit.Empty> = make();

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): MetricPluginKit<MergedProduce<Kits>, MergedRequirement<Kits>> =>
  makeKit<MergedProduce<Kits>, MergedRequirement<Kits>>(
    MetricExtensionKit.merge(...kits.map((kit) => kit.produce)),
    kits.flatMap((kit) => kit.plugins),
  );

export const register: {
  <Plugin extends MetricPlugin.Any>(
    plugin: Plugin,
  ): <Produce extends MetricExtensionKit.Any, R>(
    self: MetricPluginKit<Produce, R>,
  ) => MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    R | MetricPlugin.RequirementOf<Plugin>
  >;
  <Produce extends MetricExtensionKit.Any, R, Plugin extends MetricPlugin.Any>(
    self: MetricPluginKit<Produce, R>,
    plugin: Plugin,
  ): MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    R | MetricPlugin.RequirementOf<Plugin>
  >;
} = dual(
  2,
  <Produce extends MetricExtensionKit.Any, R, Plugin extends MetricPlugin.Any>(
    self: MetricPluginKit<Produce, R>,
    plugin: Plugin,
  ): MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    R | MetricPlugin.RequirementOf<Plugin>
  > =>
    makeKit<
      MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
      R | MetricPlugin.RequirementOf<Plugin>
    >(MetricExtensionKit.merge(self.produce, plugin.produce), [...self.plugins, plugin]),
);
