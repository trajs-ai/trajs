import { Trajectory } from "@trajs/core";
import type { Effect } from "effect";

import * as Plugin from "#/Plugin.ts";

export interface Harness<Plugins extends Record<string, Plugin.Any>> {
  readonly plugins: Plugins;
}

export const make = () => {};

export const run = (): Effect.Effect<Trajectory.TrajectoryBuffer<any>> => {
  throw new Error("Not implemented");
};
