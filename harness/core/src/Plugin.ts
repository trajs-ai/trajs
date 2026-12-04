import type { Extkits, Trajectory } from "@trajs/core";
import type { Effect } from "effect";

export type PluginProduce<Extkits extends Extkits.Any> = (
  trajectory: Trajectory.TrajectoryStream<Extkits>,
) => Effect.Effect<ReadonlyArray<Trajectory.TrajectoryPart<Extkits>>>;

export interface Plugin<Extkits extends Extkits.Any> {
  extkits: Extkits;

  produce: Effect.Effect<PluginProduce<Extkits>>;
}

export type Any = Plugin<Extkits.Any>;

export const make = () => {};
