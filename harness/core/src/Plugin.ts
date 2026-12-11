import { type ExtensionKits, type Trajectory, type TrajectoryFile } from "@trajs/core";
import { type MetricProducer, MetricProducerKit } from "@trajs/core/produce";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const PluginTypeId = "~trajs/harness/Plugin";

export type OnResponse<Extkits extends ExtensionKits.Any> = (
  trajectory: TrajectoryFile.TrajectoryFile<Extkits>,
  turn: Trajectory.TrajectoryArray<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError>;

export type PluginHandlers<Extkits extends ExtensionKits.Any> = Readonly<{
  readonly onResponse: OnResponse<Extkits>;
  readonly mapMetric: MetricProducer.MetricProducer<Extkits>;
}>;

// A toolkit only runs once its handlers are provided, so a plugin declares them
// as a requirement the same way the toolkit itself does.
type ToolkitHandlers<Extkits extends ExtensionKits.Any> = Effect.Services<Extkits["toolkit"]>;

// Until it is yielded a plugin is what it will run: the producers a layer
// supplies, and the response handler it applies.
export class Plugin<
  Pkg extends string,
  Id extends string,
  Extkits extends ExtensionKits.Any,
  R = never,
> extends Effectable.Class<
  PluginHandlers<Extkits>,
  PluginError,
  R | ToolkitHandlers<Extkits> | MetricProducerKit.ProducersFor<Extkits>
> {
  readonly [PluginTypeId]: typeof PluginTypeId = PluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly extkits: Extkits;
  readonly onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly extkits: Extkits;
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.extkits = options.extkits;
    this.onResponse =
      options.onResponse ?? Effect.succeed<OnResponse<Extkits>>(() => Effect.succeed([]));
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    PluginHandlers<Extkits>,
    PluginError,
    R | ToolkitHandlers<Extkits> | MetricProducerKit.ProducersFor<Extkits>
  > {
    const kit = MetricProducerKit.make(this.extkits);

    return Effect.all({ mapMetric: kit, onResponse: this.onResponse });
  }
}

export type Any = Plugin<string, string, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Extkits extends ExtensionKits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  extkits: Extkits,
  options: {
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, RHandler>;
  } = {},
): Plugin<Pkg, Id, Extkits, RHandler> =>
  new Plugin<Pkg, Id, Extkits, RHandler>({ packageName, id, extkits, ...options });
