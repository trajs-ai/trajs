import type { Trajectory } from "@trajs/core";
import { Effect } from "effect";

import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

export interface Harness<Kit extends PluginKit.Any> {
  readonly pluginKit: Kit;
}

export const make = <Kit extends PluginKit.Any>(kit: Kit): Harness<Kit> => ({
  pluginKit: kit,
});

export const run = <Kit extends PluginKit.Any>(
  _harness: Harness<Kit>,
): Effect.Effect<Trajectory.TrajectoryFile<any>, PluginError, PluginKit.Requirements<Kit>> =>
  Effect.die("Not implemented");
