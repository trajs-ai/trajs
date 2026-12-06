import type { Extkits, MetricProduce, Trajectory } from "@trajs/core";
import { Data, type Effect } from "effect";

import type { HarnessState } from "#/HarnessState.ts";
import type { PluginError } from "#/PluginError.ts";

/**
 * The event surface of a plugin, called once per response.
 *
 * **Details**
 *
 * `trajectory` holds the parts before `state.turnStart`, then the parts earlier plugins of the round
 * returned.
 * A metric part appended after `turnStart` takes effect from the next round on.
 * The returned parts are appended after the ones the view holds.
 * `trajectory` is the only input the parts may depend on, so replaying a trajectory gives the same
 * parts.
 *
 * @stability stable
 * @category models
 */
export type OnResponse<Extkits extends Extkits.Any> = (
  trajectory: Trajectory.TrajectoryFile<Extkits>,
  state: HarnessState<Extkits>,
) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, PluginError>;

/**
 * A plugin registered on a harness.
 *
 * **Details**
 *
 * `metrics` is the metric surface. It runs alongside the loop and appends metric parts.
 * Its failure type is `never` because a failed measurement is data, not a stream error.
 * `onResponse` is the event surface. Its effect holds the state the calls of one run share,
 * and it fails with a {@link PluginError} when the state cannot be made.
 * The tag names the registration, and `R` states which services the event surface needs.
 *
 * @stability stable
 * @category models
 */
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

/**
 * A {@link Plugin} before its tag and requirements are known.
 *
 * @stability stable
 * @category models
 */
export type Any = Plugin<string, string, Extkits.Any, any>;

/**
 * The services a plugin needs, as one union.
 *
 * @stability stable
 * @category utility types
 */
export type RequirementsOf<P> =
  P extends Plugin<infer _Pkg, infer _Id, infer _Extkits, infer R> ? R : never;
