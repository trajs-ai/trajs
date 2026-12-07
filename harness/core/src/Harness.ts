import type { Trajectory } from "@trajs/core";
import { Effect } from "effect";

import type * as LanguageModel from "#/LanguageModel.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

export interface Harness<
  Kit extends PluginKit.Any,
  Roles extends ReadonlyArray<LanguageModel.RoleKey>,
> {
  readonly pluginKit: Kit;

  readonly models: Roles;

  readonly defaultModel: Roles[number];
}

export const make = <
  Kit extends PluginKit.Any,
  const Roles extends ReadonlyArray<LanguageModel.RoleKey>,
>(
  pluginKit: Kit,
  behavior: {
    readonly models: Roles;
    readonly defaultModel: Roles[number];
  },
): Harness<Kit, Roles> => ({ pluginKit, ...behavior });

export const run = <Kit extends PluginKit.Any, Roles extends ReadonlyArray<LanguageModel.RoleKey>>(
  _harness: Harness<Kit, Roles>,
): Effect.Effect<
  Trajectory.TrajectoryFile<any>,
  PluginError,
  PluginKit.Requirements<Kit> | Roles[number]
> => Effect.die("Not implemented");
