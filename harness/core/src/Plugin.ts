import { type Extkits, type Trajectory, type TrajectoryFile } from "@trajs/core";
import { MetricProducerKit } from "@trajs/core/produce";
import { Data, Effect } from "effect";

import type { PluginError } from "#/PluginError.ts";

export type OnResponse<Extkits extends Extkits.Any> = (
  trajectory: TrajectoryFile.TrajectoryFile<Extkits>,
  turn: Trajectory.TrajectoryArray<Extkits>,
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
  metricProducerKit: MetricProducerKit.MetricProducerKit<Extkits, never>;
  // A handler resolves its roles once, when the face is run, and closes over
  // them, so the outer effect is where `R` is discharged.
  onResponse: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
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
  behavior: {
    readonly onResponse?: Effect.Effect<OnResponse<Extkits>, PluginError, R>;
    readonly metricProducerKit?: MetricProducerKit.MetricProducerKit<Extkits, never>;
  } = {},
): Plugin<Pkg, Id, Extkits, R> =>
  new Plugin<Pkg, Id, Extkits, R>({
    packageName,
    id,
    extkits,
    metricProducerKit: behavior.metricProducerKit ?? MetricProducerKit.make(extkits),
    onResponse:
      behavior.onResponse ?? Effect.succeed<OnResponse<Extkits>>(() => Effect.succeed([])),
  });

export type Any = Plugin<string, string, any, any>;

export type ExtkitsOf<P> =
  P extends Plugin<infer _Pkg, infer _Id, infer Extkits, infer _R> ? Extkits : never;

export type RequirementsOf<P> =
  P extends Plugin<infer _Pkg, infer _Id, infer _Extkits, infer R> ? R : never;
