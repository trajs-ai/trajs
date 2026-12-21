import { MetricExtensionKit, type ProduceError } from "@trajs/core";
import * as MetricProducerKit from "@trajs/core/produce/MetricProducerKit";
import { Effect, Effectable } from "effect";
import { dual } from "effect/Function";

import * as MetricPlugin from "#/MetricPlugin.ts";

type AnyKit = MetricPluginKit<MetricExtensionKit.Any, unknown>;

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

type MergedRequirement<Kits extends ReadonlyArray<AnyKit>> = RequirementOfKit<Kits[number]>;

export class MetricPluginKit<
  Produce extends MetricExtensionKit.Any = MetricExtensionKit.Empty,
  R = never,
> extends Effectable.Class<
  MetricProducerKit.MetricProducer<MetricExtensionKit.Any>,
  ProduceError,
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
    MetricProducerKit.MetricProducer<MetricExtensionKit.Any>,
    ProduceError,
    R
  > {
    const { plugins } = this;

    const kit = plugins.reduce<MetricProducerKit.MetricProducerKit<MetricExtensionKit.Any, R>>(
      (merged, plugin) =>
        MetricProducerKit.merge(
          merged,
          // SAFETY: every registered plugin's requirements are part of this kit's `R`.
          (plugin as MetricPlugin.MetricPlugin<string, string, MetricExtensionKit.Any, R>).kit,
        ),
      MetricProducerKit.make(this.produce),
    );

    return kit.asEffect();
  }
}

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
    MetricExtensionKit.merge(...plugins.map((plugin) => plugin.kit.produce)),
    plugins,
  );

export const empty: MetricPluginKit<MetricExtensionKit.Empty> = make();

export const merge = <const Kits extends ReadonlyArray<AnyKit>>(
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
    >(MetricExtensionKit.merge(self.produce, plugin.kit.produce), [...self.plugins, plugin]),
);
