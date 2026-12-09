import type { TrajectoryFile } from "@trajs/core";
import { Effect } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

import type * as ModelRole from "#/ModelRole.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as PluginKit from "#/PluginKit.ts";

// The roles a `Harness` registers as models.
export type Roles = ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>;

export interface Harness<Kit extends PluginKit.Any, RoleKeys extends Roles> {
  readonly pluginKit: Kit;

  // The roles registered in addition to the official `ModelRole.Default`.
  readonly models: RoleKeys;
}

export const make = <Kit extends PluginKit.Any, const RoleKeys extends Roles>(
  pluginKit: Kit,
  behavior: {
    readonly models: RoleKeys;
  },
): Harness<Kit, RoleKeys> => ({ pluginKit, ...behavior });

// `run` answers with `Default` when a turn names no model, so its binding is a
// requirement too.
export type Requirements<Kit extends PluginKit.Any, RoleKeys extends Roles> =
  | PluginKit.Requirements<Kit>
  | ModelRole.Requirements<[...RoleKeys, typeof ModelRole.Default]>;

export const run = <Kit extends PluginKit.Any, RoleKeys extends Roles>(
  _harness: Harness<Kit, RoleKeys>,
): Effect.Effect<
  TrajectoryFile.TrajectoryFile<PluginKit.ExtkitsOf<Kit>>,
  PluginError,
  Requirements<Kit, RoleKeys>
> => Effect.die("Not implemented");
