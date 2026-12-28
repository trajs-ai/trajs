import { Context, Effect, Effectable, Stream } from "effect";

import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as MetricPlugin from "#/MetricPlugin.ts";

export type ProducerOf<Plugins extends MetricPlugin.Any> = MetricPlugin.MetricProducer<
  MergedProduce<Plugins>,
  DependenciesOf<Plugins>
>;

export type RequirementsOf<Plugins extends MetricPlugin.Any> = MetricPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends MetricPlugin.Any> = MetricPlugin.DependenciesOf<Plugins>;

export type Any = MetricPluginKit<MetricPlugin.Any>;

type MergedProduce<Plugins extends MetricPlugin.Any> = MetricExtensionKit.Merged<
  readonly [MetricPlugin.ProduceOf<Plugins>]
>;

export class MetricPluginKit<Plugins extends MetricPlugin.Any> extends Effectable.Class<
  ProducerOf<Plugins>,
  never,
  MetricPlugin.RequirementOf<Plugins>
> {
  readonly produce: MergedProduce<Plugins>;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(plugins: ReadonlyArray<Plugins> = []) {
    super();

    // SAFETY: merging the registered plugins' kits yields their merged extensions.
    this.produce = MetricExtensionKit.merge(
      ...plugins.map((plugin) => plugin.produce),
    ) as MergedProduce<Plugins>;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<ProducerOf<Plugins>, never, MetricPlugin.RequirementOf<Plugins>> {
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

      // SAFETY: every producer's metrics belong to the merged plugin produce.
      return mergeProducers(producers) as ProducerOf<Plugins>;
    });
  }
}

const mergeProducers = <R>(
  producers: ReadonlyArray<MetricPlugin.MetricProducer<MetricExtensionKit.Any, R>>,
): MetricPlugin.MetricProducer<MetricExtensionKit.Any, R> => {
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

export const make = <const Plugins extends ReadonlyArray<MetricPlugin.Any>>(
  ...plugins: Plugins
): MetricPluginKit<Plugins[number]> =>
  // SAFETY: `Plugins` is the tuple of registered plugins, so its element union is `Plugins[number]`.
  new MetricPluginKit<Plugins[number]>(plugins);

export const empty: MetricPluginKit<never> = make();

type Merged<Kits extends ReadonlyArray<Any>> =
  Kits[number] extends MetricPluginKit<infer Plugins> ? Plugins : never;

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): MetricPluginKit<Merged<Kits>> =>
  // SAFETY: flattening the kits preserves the union of their plugins, matching `Merged`.
  new MetricPluginKit<Merged<Kits>>(kits.flatMap((kit) => kit.plugins) as any);
