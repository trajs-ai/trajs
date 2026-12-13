import type { TrajectoryFile } from "@trajs/core";
import { Effect } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

import type * as ModelRole from "#/ModelRole.ts";
import type * as Plugin from "#/Plugin.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

// The roles a `Harness` registers as models.
export type Roles = ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>;

export interface Harness<Plugins extends ReadonlyArray<Plugin.Any>, RoleKeys extends Roles> {
  readonly pluginKit: PluginKit.PluginKit<Plugins>;

  // The roles registered in addition to the official `ModelRole.Default`.
  readonly models: RoleKeys;
}

export const make = <const Plugins extends ReadonlyArray<Plugin.Any>, const RoleKeys extends Roles>(
  pluginKit: PluginKit.PluginKit<Plugins>,
  options: {
    readonly models: RoleKeys;
  },
): Harness<Plugins, RoleKeys> => ({ pluginKit, ...options });

// `run` answers with `Default` when a turn names no model, so its binding is a
// requirement too.
export type Requirements<Plugins extends ReadonlyArray<Plugin.Any>, RoleKeys extends Roles> =
  | Effect.Services<PluginKit.PluginKit<Plugins>>
  | ModelRole.Requirements<[...RoleKeys, typeof ModelRole.Default]>;

export const run = <const Plugins extends ReadonlyArray<Plugin.Any>, RoleKeys extends Roles>(
  _harness: Harness<Plugins, RoleKeys>,
): Effect.Effect<
  TrajectoryFile.TrajectoryFile<PluginKit.ExtkitsOf<Plugins>>,
  PluginError,
  Requirements<Plugins, RoleKeys>
> => Effect.die("Not implemented");
