import { type MetricExtensionKit, type ProduceError } from "@trajs/core";
import type { MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable } from "effect";

export const MetricPluginTypeId = "~trajs/harness/MetricPlugin";

export class MetricPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends MetricExtensionKit.Any,
  R = never,
> extends Effectable.Class<MetricProducerKit.MetricProducer<Produce>, ProduceError, R> {
  readonly [MetricPluginTypeId]: typeof MetricPluginTypeId = MetricPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly kit: MetricProducerKit.MetricProducerKit<Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly kit: MetricProducerKit.MetricProducerKit<Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.kit = options.kit;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<MetricProducerKit.MetricProducer<Produce>, ProduceError, R> {
    return this.kit.asEffect();
  }
}

export type Any = MetricPlugin<string, string, MetricExtensionKit.Any, any>;

export const make =
  <const Pkg extends string, const Id extends string>(packageName: Pkg, id: Id) =>
  <Produce extends MetricExtensionKit.Any, R = never>(
    kit: MetricProducerKit.MetricProducerKit<Produce, R>,
  ): MetricPlugin<Pkg, Id, Produce, R> =>
    new MetricPlugin({
      packageName,
      id,
      kit,
    });
