import {
  type ExtensionKits,
  type ProduceError,
  Prompt,
  Trajectory,
  TrajectoryError,
  TrajectoryFile,
  TrajectoryStore,
} from "@trajs/core";
import { Effect, Effectable, Schema } from "effect";

import * as EventPlugin from "#/EventPlugin.archive.ts";
import * as EventPluginKit from "#/EventPluginKit.archive.ts";
import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import * as MetricPlugin from "#/MetricPlugin.ts";
import * as MetricPluginKit from "#/MetricPluginKit.ts";
import type * as PluginError from "#/PluginError.ts";
import * as PluginKits from "#/PluginKits.ts";

export class HarnessMetadata extends Schema.Class<
  HarnessMetadata,
  { readonly brand: unique symbol }
>("HarnessMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type HarnessError =
  | PluginError.PluginError
  | ProduceError
  | TrajectoryError
  | TrajectoryStore.TrajectoryStoreError;

export interface RunOptions {}

export interface HarnessRunner<Extkits extends ExtensionKits.Any, R = never> {
  readonly run: (
    input?: Prompt.Prompt,
    options?: RunOptions,
  ) => Trajectory.Trajectory<Extkits, HarnessError, R>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, HarnessError>,
    HarnessError
  >;
}

type DependenciesOfPlugin<Plugin> =
  Plugin extends MetricPlugin.MetricPlugin<any, any, any, infer Deps extends Dependencies>
    ? DependencyServices<Deps>
    : never;

type DependenciesOfKit<Kit> =
  Kit extends MetricPluginKit.MetricPluginKit<any, infer Plugins>
    ? DependenciesOfPlugin<Plugins>
    : never;

type RuntimeDependencies<Kits extends PluginKits.Any> =
  | TrajectoryStore.TrajectoryStore
  | DependenciesOfKit<PluginKits.MetricPluginKitOf<Kits>>;

export class Harness<Kits extends PluginKits.Any, R = never> extends Effectable.Class<
  HarnessRunner<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>>,
  HarnessError,
  R
> {
  readonly id: string;
  readonly metadata: HarnessMetadata;
  readonly pluginKits: Kits;

  constructor(options: {
    readonly id: string;
    readonly metadata: HarnessMetadata;
    readonly pluginKits: Kits;
  }) {
    super();

    this.id = options.id;
    this.metadata = options.metadata;
    this.pluginKits = options.pluginKits;
  }

  asEffect(): Effect.Effect<
    HarnessRunner<PluginKits.ExtensionKitsOf<Kits>, RuntimeDependencies<Kits>>,
    HarnessError,
    R
  > {
    throw new Error("Not implemented");
  }
}

export type Any = Harness<PluginKits.Any, any>;

export const make = <Kits extends PluginKits.Any>({
  id,
  pluginKits,
  name,
  description,
}: {
  readonly id: string;
  readonly pluginKits: Kits;
  readonly name?: string;
  readonly description?: string;
}): Harness<Kits> =>
  new Harness({
    id,
    metadata: new HarnessMetadata({ name, description }),
    pluginKits,
  });

export const empty = make({ id: "@trajs/harness/empty", pluginKits: PluginKits.empty });

type EventKitOf<Plugin extends EventPlugin.Any> = ReturnType<typeof EventPluginKit.make<[Plugin]>>;

type MetricKitOf<Plugin extends MetricPlugin.Any> = ReturnType<
  typeof MetricPluginKit.make<[Plugin]>
>;

export const registerEvent =
  <Plugin extends EventPlugin.Any>(plugin: Plugin) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<[Kits, PluginKits.FromEvent<EventKitOf<Plugin>>]>,
    RHarness | EventPlugin.RequirementOf<Plugin>
  > =>
    new Harness({
      id: harness.id,
      metadata: harness.metadata,
      pluginKits: PluginKits.merge(
        harness.pluginKits,
        PluginKits.make({ event: EventPluginKit.make(plugin) }),
      ),
    });

export const registerMetric =
  <Plugin extends MetricPlugin.Any>(plugin: Plugin) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<[Kits, PluginKits.FromMetric<MetricKitOf<Plugin>>]>,
    RHarness | MetricPlugin.RequirementOf<Plugin>
  > =>
    new Harness({
      id: harness.id,
      metadata: harness.metadata,
      pluginKits: PluginKits.merge(
        harness.pluginKits,
        PluginKits.make({ metric: MetricPluginKit.make(plugin) }),
      ),
    });
