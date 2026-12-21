import {
  type EventExtensionKit,
  type ExtensionKits,
  type MetricExtensionKit,
  type ProduceError,
  Prompt,
  Trajectory,
  TrajectoryError,
  TrajectoryFile,
} from "@trajs/core";
import { Effect, Effectable } from "effect";

import * as EventPlugin from "#/EventPlugin.ts";
import type * as EventPluginKit from "#/EventPluginKit.ts";
import * as MetricPlugin from "#/MetricPlugin.ts";
import type * as MetricPluginKit from "#/MetricPluginKit.ts";
import type * as PluginError from "#/PluginError.ts";
import type * as PluginKits from "#/PluginKits.ts";

export type HarnessError = PluginError.PluginError | ProduceError | TrajectoryError;

export interface RunOptions {}

export interface HarnessRunner<Extkits extends ExtensionKits.Any, R = never> {
  readonly run: (
    input?: Prompt.Prompt,
    options?: RunOptions,
  ) => Trajectory.TrajectoryStream<Extkits, HarnessError, R>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, HarnessError>,
    HarnessError
  >;
}

export class Harness<Kits extends PluginKits.Any, R = never> extends Effectable.Class<
  HarnessRunner<PluginKits.ExtensionKitsOf<Kits>>,
  HarnessError,
  R
> {
  asEffect(): Effect.Effect<HarnessRunner<PluginKits.ExtensionKitsOf<Kits>>, HarnessError, R> {
    throw new Error("Not implemented");
  }
}

export type Any = Harness<PluginKits.Any, any>;

export const make = () => {
  throw new Error("Not implemented");
};

export const registerEvent =
  <Produce extends EventExtensionKit.Any, RPlugin>(
    plugin: EventPlugin.EventPlugin<string, string, Produce, RPlugin>,
  ) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<[Kits, PluginKits.FromEvent<EventPluginKit.EventPluginKit<Produce, RPlugin>>]>,
    RHarness | RPlugin
  > => {
    throw new Error("Not implemented");
  };

export const registerMetric =
  <Produce extends MetricExtensionKit.Any, RPlugin>(
    plugin: MetricPlugin.MetricPlugin<string, string, Produce, RPlugin>,
  ) =>
  <Kits extends PluginKits.Any, RHarness>(
    harness: Harness<Kits, RHarness>,
  ): Harness<
    PluginKits.Merge<
      [Kits, PluginKits.FromMetric<MetricPluginKit.MetricPluginKit<Produce, RPlugin>>]
    >,
    RHarness | RPlugin
  > => {
    throw new Error("Not implemented");
  };

export const registerToolkit = () => () => {
  throw new Error("Not implemented");
};
