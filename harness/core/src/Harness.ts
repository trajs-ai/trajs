import { Trajectory } from "@trajs/core";
import { Effect } from "effect";

import * as Plugin from "#/Plugin.ts";

export interface Harness<Plugins extends Record<string, Plugin.Any>> {
  readonly plugins: Plugins;
}

export const make = () => {};

export const run: Effect.Effect<Trajectory.TrajectoryFile<any>> = Effect.die("Not implemented");
