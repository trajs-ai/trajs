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

  // A part names a model by modelId, so the roles are resolved into a modelId
  // table when the run starts.
  readonly models: Roles;

  // The model a response falls back to when no part names one. Requiring it
  // keeps a run from picking a model by accident.
  readonly defaultModel: Roles[number];
}

export interface Behavior<Roles extends ReadonlyArray<LanguageModel.RoleKey>> {
  readonly models: Roles;
  readonly defaultModel: Roles[number];
}

export const make = <
  Kit extends PluginKit.Any,
  const Roles extends ReadonlyArray<LanguageModel.RoleKey>,
>(
  pluginKit: Kit,
  behavior: Behavior<Roles>,
): Harness<Kit, Roles> => ({ pluginKit, ...behavior });

export const run = <Kit extends PluginKit.Any, Roles extends ReadonlyArray<LanguageModel.RoleKey>>(
  _harness: Harness<Kit, Roles>,
): Effect.Effect<
  Trajectory.TrajectoryFile<any>,
  PluginError,
  PluginKit.Requirements<Kit> | Roles[number]
> => Effect.die("Not implemented");
