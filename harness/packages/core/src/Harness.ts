import {
  type ExtensionKits,
  type MetricExtensionKit,
  type ProduceError,
  EventExtensionKit,
  Prompt,
  Trajectory,
  TrajectoryError,
  TrajectoryFile,
} from "@trajs/core";
import { Context, Effect, Pipeable } from "effect";

import * as EventPlugin from "#/EventPlugin.ts";
import * as MetricPlugin from "#/MetricPlugin.ts";
import type * as PluginError from "#/PluginError.ts";

export type HarnessError = PluginError.PluginError | ProduceError | TrajectoryError;

export interface RunOptions {}

export interface Harness<Extkits extends ExtensionKits.Any, R = never> extends Pipeable.Pipeable {
  readonly run: (
    input?: Prompt.Prompt,
    options?: RunOptions,
  ) => Effect.Effect<Trajectory.TrajectoryStream<Extkits, HarnessError>, HarnessError, R>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, HarnessError>,
    HarnessError
  >;
}

export const Harness = Context.Service<Harness<ExtensionKits.Empty>>("harness/Harness");

export type Any = Harness<ExtensionKits.Any, any>;

export const make = () => {
  throw new Error("Not implemented");
};

export const registerEvent =
  <Produce extends EventExtensionKit.Any, RPlugin>(
    plugin: EventPlugin.EventPlugin<string, string, Produce, RPlugin>,
  ) =>
  <Extkits extends ExtensionKits.Any, RHarness>(
    harness: Harness<Extkits, RHarness>,
  ): Harness<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromEvent<Produce>]>,
    RHarness | RPlugin
  > => {
    throw new Error("Not implemented");
  };

export const registerMetric =
  <Produce extends MetricExtensionKit.Any, RPlugin>(
    plugin: MetricPlugin.MetricPlugin<string, string, Produce, RPlugin>,
  ) =>
  <Extkits extends ExtensionKits.Any, RHarness>(
    harness: Harness<Extkits, RHarness>,
  ): Harness<
    ExtensionKits.Merge<[Extkits, ExtensionKits.FromMetric<Produce>]>,
    RHarness | RPlugin
  > => {
    throw new Error("Not implemented");
  };

export const registerToolkit = () => () => {
  throw new Error("Not implemented");
};
