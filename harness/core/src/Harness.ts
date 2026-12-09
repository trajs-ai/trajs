import type { TrajectoryFile } from "@trajs/core";
import { Effect } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

import type * as ModelRole from "#/ModelRole.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

export interface Harness<
  Kit extends PluginKit.Any,
  Roles extends ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>,
> {
  readonly pluginKit: Kit;

  // The roles registered in addition to the official `ModelRole.Default`.
  readonly models: Roles;
}

export const make = <
  Kit extends PluginKit.Any,
  const Roles extends ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>,
>(
  pluginKit: Kit,
  behavior: {
    readonly models: Roles;
  },
): Harness<Kit, Roles> => ({ pluginKit, ...behavior });

export const run = <
  Kit extends PluginKit.Any,
  Roles extends ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>,
>(
  _harness: Harness<Kit, Roles>,
): Effect.Effect<
  TrajectoryFile.TrajectoryFile<any>,
  PluginError,
  | PluginKit.Requirements<Kit>
  | Roles[number]["Identifier"]
  | (typeof ModelRole.Default)["Identifier"]
> => Effect.die("Not implemented");
