import { MetricExtensionKit } from "@trajs/core";
import { Context, Effect, Effectable, Stream } from "effect";
import { dual } from "effect/Function";

import * as MetricPlugin from "#/MetricPlugin.ts";

export type Any = MetricPluginKit<MetricExtensionKit.Any, any>;

export type RequirementsOf<Plugins extends MetricPlugin.Any> = MetricPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends MetricPlugin.Any> = MetricPlugin.DependenciesOf<Plugins>;

export type ProducerOf<
  Produce extends MetricExtensionKit.Any,
  Plugins extends MetricPlugin.Any,
> = MetricPlugin.MetricProducer<
  Produce,
  MetricPlugin.MetricResult<Produce>,
  DependenciesOf<Plugins>
>;

type MergedPluginProduce<Plugins extends ReadonlyArray<MetricPlugin.Any>> =
  MetricExtensionKit.Merged<{
    readonly [Index in keyof Plugins]: MetricPlugin.ProduceOf<Plugins[Index]>;
  }>;

type Producing = { readonly produce: MetricExtensionKit.Any };

type MergedProduce<Entries extends ReadonlyArray<Producing>> = MetricExtensionKit.Merged<{
  readonly [Index in keyof Entries]: Entries[Index]["produce"];
}>;

type PluginsOfKit<Kit> =
  Kit extends MetricPluginKit<MetricExtensionKit.Any, infer Plugins> ? Plugins : never;

type MergedPlugins<Kits extends ReadonlyArray<Any>> = PluginsOfKit<Kits[number]>;

export class MetricPluginKit<
  Produce extends MetricExtensionKit.Any = MetricExtensionKit.Empty,
  Plugins extends MetricPlugin.Any = never,
> extends Effectable.Class<
  MetricPlugin.MetricProducer<
    Produce,
    MetricPlugin.MetricResult<Produce>,
    MetricPlugin.DependenciesOf<Plugins>
  >,
  never,
  MetricPlugin.RequirementOf<Plugins>
> {
  readonly produce: Produce;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(produce: Produce, plugins: ReadonlyArray<Plugins> = []) {
    super();

    this.produce = produce;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    MetricPlugin.MetricProducer<
      Produce,
      MetricPlugin.MetricResult<Produce>,
      MetricPlugin.DependenciesOf<Plugins>
    >,
    never,
    MetricPlugin.RequirementOf<Plugins>
  > {
    const { plugins } = this;

    return Effect.gen(function* () {
      const context = yield* Effect.context<MetricPlugin.RequirementOf<Plugins>>();

      const producers = yield* Effect.forEach(plugins, (plugin) =>
        // SAFETY: every registered plugin's handler is part of this kit's `R`.
        (plugin as MetricPlugin.Any).asEffect().pipe(
          // SAFETY: the kit context contains every registered plugin's handler.
          Effect.provideContext(context as Context.Context<MetricPlugin.Handler<any, any, any>>),
        ),
      );

      return mergeProducers(producers);
    });
  }
}

const mergeProducers = <D>(
  producers: ReadonlyArray<MetricPlugin.MetricProducer<MetricExtensionKit.Any, any, D>>,
): MetricPlugin.MetricProducer<MetricExtensionKit.Any, any, D> => {
  // A producer drains the stream it is given, even when it emits no metrics.
  if (producers.length === 0) return (stream) => stream.pipe(Stream.drain);

  if (producers.length === 1) return producers[0];

  return (stream) =>
    Effect.gen(function* () {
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

const makeKit = <Produce extends MetricExtensionKit.Any, Plugins extends MetricPlugin.Any>(
  produce: MetricExtensionKit.Any,
  plugins: ReadonlyArray<Plugins>,
): MetricPluginKit<Produce, Plugins> =>
  // SAFETY: callers derive `Produce` and `Plugins` from the registered `plugins`.
  new MetricPluginKit<Produce, Plugins>(produce as Produce, plugins);

export const make = <const Plugins extends ReadonlyArray<MetricPlugin.Any>>(
  ...plugins: Plugins
): MetricPluginKit<MergedPluginProduce<Plugins>, Plugins[number]> =>
  makeKit<MergedPluginProduce<Plugins>, Plugins[number]>(
    MetricExtensionKit.merge(...plugins.map((plugin) => plugin.produce)),
    plugins,
  );

export const empty: MetricPluginKit<MetricExtensionKit.Empty> = make();

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): MetricPluginKit<MergedProduce<Kits>, MergedPlugins<Kits>> =>
  makeKit<MergedProduce<Kits>, MergedPlugins<Kits>>(
    MetricExtensionKit.merge(...kits.map((kit) => kit.produce)),
    kits.flatMap((kit) => kit.plugins),
  );

export const register: {
  <Plugin extends MetricPlugin.Any>(
    plugin: Plugin,
  ): <Produce extends MetricExtensionKit.Any, Plugins extends MetricPlugin.Any>(
    self: MetricPluginKit<Produce, Plugins>,
  ) => MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    Plugins | Plugin
  >;
  <
    Produce extends MetricExtensionKit.Any,
    Plugins extends MetricPlugin.Any,
    Plugin extends MetricPlugin.Any,
  >(
    self: MetricPluginKit<Produce, Plugins>,
    plugin: Plugin,
  ): MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    Plugins | Plugin
  >;
} = dual(
  2,
  <
    Produce extends MetricExtensionKit.Any,
    Plugins extends MetricPlugin.Any,
    Plugin extends MetricPlugin.Any,
  >(
    self: MetricPluginKit<Produce, Plugins>,
    plugin: Plugin,
  ): MetricPluginKit<
    MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>,
    Plugins | Plugin
  > =>
    makeKit<MetricExtensionKit.Merged<[Produce, MetricPlugin.ProduceOf<Plugin>]>, Plugins | Plugin>(
      MetricExtensionKit.merge(self.produce, plugin.produce),
      [...self.plugins, plugin],
    ),
);
