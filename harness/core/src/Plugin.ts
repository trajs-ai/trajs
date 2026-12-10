import { type Extkits, type MetricExtkit, type Trajectory, type TrajectoryFile } from "@trajs/core";
import { type MetricProducer, MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export type OnResponse<Extkits extends Extkits.Any> = (
  trajectory: TrajectoryFile.TrajectoryFile<Extkits>,
  turn: Trajectory.TrajectoryArray<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError>;

type ExtOf<
  E extends Extkits.Any,
  Tag extends MetricExtkit.Tags<E["metricExtkit"]>,
> = MetricExtkit.Exts<E["metricExtkit"]>[Tag];

export type PluginHandlers<Extkits extends Extkits.Any> = Readonly<{
  readonly onResponse: OnResponse<Extkits>;
  readonly mapMetric: MetricProducer.MetricProducer<Extkits>;
}>;

// A toolkit only runs once its handlers are provided, so a plugin declares them
// as a requirement the same way the toolkit itself does.
type ToolkitHandlers<Extkits extends Extkits.Any> = Effect.Services<Extkits["toolkit"]>;

// Until it is yielded a plugin is what it will run: the producers it derives
// metrics with, and the response handler it applies.
export class Plugin<
  Pkg extends string,
  Id extends string,
  Extkits extends Extkits.Any,
  R = never,
> extends Effectable.Class<PluginHandlers<Extkits>, PluginError, R | ToolkitHandlers<Extkits>> {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly extkits: Extkits;
  readonly onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
  readonly producers: MetricProducerKit.Producers<Extkits, R>;
  readonly sessionProducers: MetricProducerKit.SessionProducers<Extkits, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly extkits: Extkits;
    readonly onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
    readonly producers: MetricProducerKit.Producers<Extkits, R>;
    readonly sessionProducers: MetricProducerKit.SessionProducers<Extkits, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.extkits = options.extkits;
    this.onResponse = options.onResponse;
    this.producers = options.producers;
    this.sessionProducers = options.sessionProducers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<PluginHandlers<Extkits>, PluginError, R | ToolkitHandlers<Extkits>> {
    const onResponse = this.onResponse;
    const kit = MetricProducerKit.make(this.extkits);
    const layer = kit.toLayer(this.producers, this.sessionProducers);

    return Effect.gen(function* () {
      const mapMetric = yield* kit.pipe(Effect.provide(layer));

      return { mapMetric, onResponse: yield* onResponse } satisfies PluginHandlers<Extkits>;
    });
  }
}

export type Any = Plugin<string, string, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Extkits extends Extkits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  extkits: Extkits,
  options: {
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, RHandler>;
  } = {},
): Plugin<Pkg, Id, Extkits, RHandler> =>
  new Plugin({
    packageName,
    id,
    extkits,
    onResponse: options.onResponse ?? Effect.succeed<OnResponse<Extkits>>(() => Effect.succeed([])),
    producers: {},
    sessionProducers: {},
  });

// A plugin is what it will run, so adding a producer is a combinator over it,
// the same shape as the kit's own records.
export const register =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.MetricProducerOf<Extkits, ExtOf<Extkits, Tag>, RProducer>,
  ) =>
  <Pkg extends string, Id extends string, R>(
    plugin: Plugin<Pkg, Id, Extkits, R>,
  ): Plugin<Pkg, Id, Extkits, R | RProducer> => {
    const producers: MetricProducerKit.Producers<Extkits, R | RProducer> = {
      ...plugin.producers,
      [tag]: [...(plugin.producers[tag] ?? []), producer],
    };

    return new Plugin<Pkg, Id, Extkits, R | RProducer>({
      packageName: plugin.packageName,
      id: plugin.id,
      extkits: plugin.extkits,
      onResponse: plugin.onResponse,
      producers,
      sessionProducers: plugin.sessionProducers,
    });
  };

export const registerSession =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.SessionMetricProducerOf<Extkits, ExtOf<Extkits, Tag>, RProducer>,
  ) =>
  <Pkg extends string, Id extends string, R>(
    plugin: Plugin<Pkg, Id, Extkits, R>,
  ): Plugin<Pkg, Id, Extkits, R | RProducer> => {
    const sessionProducers: MetricProducerKit.SessionProducers<Extkits, R | RProducer> = {
      ...plugin.sessionProducers,
      [tag]: [...(plugin.sessionProducers[tag] ?? []), producer],
    };

    return new Plugin<Pkg, Id, Extkits, R | RProducer>({
      packageName: plugin.packageName,
      id: plugin.id,
      extkits: plugin.extkits,
      onResponse: plugin.onResponse,
      producers: plugin.producers,
      sessionProducers,
    });
  };
