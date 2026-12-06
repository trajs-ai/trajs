import type { Extkits, MetricProduce, Trajectory } from "@trajs/core";
import { Data, type Effect } from "effect";

import type { HarnessState } from "#/HarnessState.ts";
import type { PluginError } from "#/PluginError.ts";

export type OnResponse<Extkits extends Extkits.Any> = (
  trajectory: Trajectory.TrajectoryFile<Extkits>,
  state: HarnessState<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError>;

export class Plugin<
  Pkg extends string,
  Id extends string,
  Extkits extends Extkits.Any,
  R = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  extkits: Extkits;
  metrics: MetricProduce.MetricProduce<Extkits["metricExtkit"], never>;
  onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export type Any = Plugin<string, string, Extkits.Any, any>;

export type RequirementsOf<P> =
  P extends Plugin<infer _Pkg, infer _Id, infer _Extkits, infer R> ? R : never;
