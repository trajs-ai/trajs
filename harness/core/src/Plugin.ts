import { MetricProduce, type Extkits, type Trajectory } from "@trajs/core";
import { Data, Effect } from "effect";

import type { HarnessState } from "#/HarnessState.ts";
import type { PluginError } from "#/PluginError.ts";

export type OnResponse<Extkits extends Extkits.Any, R = never> = (
  trajectory: Trajectory.TrajectoryFile<Extkits>,
  state: HarnessState<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError, R>;

export interface Behavior<Extkits extends Extkits.Any, R = never> {
  readonly onResponse?: OnResponse<Extkits, R>;
  readonly metricProduce?: MetricProduce.MetricProduce<Extkits["metricExtkit"], never>;
}

export class Plugin<
  Pkg extends string,
  Id extends string,
  Extkits extends Extkits.Any,
  R = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  extkits: Extkits;
  metricProduce: MetricProduce.MetricProduce<Extkits["metricExtkit"], never>;
  onResponse: OnResponse<Extkits, R>;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export const make = <
  const Pkg extends string,
  const Id extends string,
  Extkits extends Extkits.Any,
  R = never,
>(
  packageName: Pkg,
  id: Id,
  extkits: Extkits,
  behavior: Behavior<Extkits, R> = {},
): Plugin<Pkg, Id, Extkits, R> =>
  new Plugin<Pkg, Id, Extkits, R>({
    packageName,
    id,
    extkits,
    metricProduce: behavior.metricProduce ?? MetricProduce.make(extkits.metricExtkit),
    onResponse: behavior.onResponse ?? (() => Effect.succeed([])),
  });

export type Any = Plugin<string, string, any, any>;

export type RequirementsOf<P> =
  P extends Plugin<infer _Pkg, infer _Id, infer _Extkits, infer R> ? R : never;
