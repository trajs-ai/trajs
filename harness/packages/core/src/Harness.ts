import {
  type ExtensionKits,
  type ProduceError,
  type Prompt,
  type TrajectoryFile,
} from "@trajs/core";
import { Chunk, Context, Effect, Pipeable } from "effect";

import type * as EventPlugin from "#/EventPlugin.ts";
import type * as MetricPlugin from "#/MetricPlugin.ts";
import type * as PluginError from "#/PluginError.ts";
import type * as ToolRegistry from "#/ToolRegistry.ts";
import type * as ToolRuntime from "#/ToolRuntime.ts";

export type HarnessError = PluginError.PluginError | ProduceError;

export interface Harness<Extkits extends ExtensionKits.Any> extends Pipeable.Pipeable {
  readonly run: (input: Prompt.Prompt) => Effect.Effect<void, HarnessError>;

  readonly trajectory: Effect.Effect<TrajectoryFile.TrajectoryFile<Extkits>, HarnessError>;
}

export class UnknownHarness extends Context.Service<UnknownHarness, Harness<ExtensionKits.Any>>()(
  "@trajs/harness/UnknownHarness",
) {}

type AnyToolRegistry = ToolRegistry.ToolRegistry<any, any, any, any>;

interface Registrations {
  readonly eventPlugins: Chunk.Chunk<EventPlugin.Any>;
  readonly metricPlugins: Chunk.Chunk<MetricPlugin.Any>;
  readonly toolRegistries: Chunk.Chunk<AnyToolRegistry>;
  readonly toolRuntimes: Chunk.Chunk<ToolRuntime.Any>;
}

const emptyRegistrations: Registrations = {
  eventPlugins: Chunk.empty(),
  metricPlugins: Chunk.empty(),
  toolRegistries: Chunk.empty(),
  toolRuntimes: Chunk.empty(),
};

const registrations = new WeakMap<object, Registrations>();

const update = <Extkits extends ExtensionKits.Any, Output extends ExtensionKits.Any>(
  self: Harness<Extkits>,
  update: (registrations: Registrations) => Registrations,
): Harness<Output> => {
  // SAFETY: the updated registrations are included in the output Extkits type.
  const harness = Object.assign(Object.create(Pipeable.Prototype), self) as Harness<Output>;

  registrations.set(harness, update(registrations.get(self) ?? emptyRegistrations));

  return harness;
};

export const registerEventPlugin =
  <Plugin extends EventPlugin.Any>(plugin: Plugin) =>
  <Extkits extends ExtensionKits.Any>(
    self: Harness<Extkits>,
  ): Harness<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromEvent<EventPlugin.ProduceOf<Plugin>>]>
  > =>
    update(self, (current) => ({
      ...current,
      eventPlugins: current.eventPlugins.pipe(Chunk.append(plugin)),
    }));

export const registerMetricPlugin =
  <Plugin extends MetricPlugin.Any>(plugin: Plugin) =>
  <Extkits extends ExtensionKits.Any>(
    self: Harness<Extkits>,
  ): Harness<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromMetric<MetricPlugin.ProduceOf<Plugin>>]>
  > =>
    update(self, (current) => ({
      ...current,
      metricPlugins: current.metricPlugins.pipe(Chunk.append(plugin)),
    }));

export const registerToolRegistry =
  (registry: AnyToolRegistry) =>
  <Extkits extends ExtensionKits.Any>(self: Harness<Extkits>): Harness<Extkits> =>
    update(self, (current) => ({
      ...current,
      toolRegistries: current.toolRegistries.pipe(Chunk.append(registry)),
    }));

export const registerToolRuntime =
  (runtime: ToolRuntime.Any) =>
  <Extkits extends ExtensionKits.Any>(self: Harness<Extkits>): Harness<Extkits> =>
    update(self, (current) => ({
      ...current,
      toolRuntimes: current.toolRuntimes.pipe(Chunk.append(runtime)),
    }));
