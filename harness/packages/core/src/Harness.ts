import type { TrajectoryFile } from "@trajs/core";
import { Effect } from "effect";

import type * as Model from "#/Model.ts";
import type * as ModelRole from "#/ModelRole.ts";
import type * as Plugin from "#/Plugin.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

export type Roles = ReadonlyArray<ModelRole.Key<Model.Model>>;

export interface Harness<Plugins extends ReadonlyArray<Plugin.Any>, RoleKeys extends Roles> {
  readonly pluginKit: PluginKit.PluginKit<Plugins>;
  readonly models: RoleKeys;
}

export const make = <const Plugins extends ReadonlyArray<Plugin.Any>, const RoleKeys extends Roles>(
  pluginKit: PluginKit.PluginKit<Plugins>,
  options: {
    readonly models: RoleKeys;
  },
): Harness<Plugins, RoleKeys> => ({ pluginKit, ...options });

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
