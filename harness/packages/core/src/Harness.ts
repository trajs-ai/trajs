import {
  EventExtensionKit,
  type ExtensionKits,
  type ProduceError,
  type Prompt,
  type TrajectoryFile,
} from "@trajs/core";
import { Context, Effect, type Layer } from "effect";
import { dual } from "effect/Function";

import * as EventPlugin from "#/EventPlugin.ts";
import type { PluginError } from "#/PluginError.ts";

export type HarnessError = PluginError | ProduceError;

export interface Harness {
  readonly run: (input: Prompt.Prompt) => Effect.Effect<void, HarnessError>;

  readonly trajectory: Effect.Effect<
    TrajectoryFile.TrajectoryFile<ExtensionKits.Any>,
    HarnessError
  >;
}

export const Harness = Context.Service<Harness, Harness>()("@trajs/harness/Harness");

type ProduceOf<Plugin extends EventPlugin.Any> =
  Plugin extends EventPlugin.EventPlugin<any, any, infer Produce, any> ? Produce : never;

type RequirementOf<Plugin extends EventPlugin.Any> =
  Plugin extends EventPlugin.EventPlugin<any, any, any, infer R> ? R : never;

type Handler = EventPlugin.OnResponse<EventExtensionKit.Any>;

type Registered<
  A extends ReadonlyArray<Handler>,
  E,
  R,
  Plugin extends EventPlugin.Any,
> = Effect.Effect<
  readonly [...A, EventPlugin.OnResponse<ProduceOf<Plugin>>],
  E | PluginError,
  Exclude<R | RequirementOf<Plugin>, EventExtensionKit.Requirements<ProduceOf<Plugin>>>
>;

export const empty: Effect.Effect<readonly [], never, never> = Effect.succeed([] as const);

export const register: {
  <Plugin extends EventPlugin.Any>(
    plugin: Plugin,
  ): <A extends ReadonlyArray<Handler>, E, R>(
    self: Effect.Effect<A, E, R>,
  ) => Registered<A, E, R, Plugin>;
  <A extends ReadonlyArray<Handler>, E, R, Plugin extends EventPlugin.Any>(
    self: Effect.Effect<A, E, R>,
    plugin: Plugin,
  ): Registered<A, E, R, Plugin>;
} = dual(
  2,
  <A extends ReadonlyArray<Handler>, E, R, Plugin extends EventPlugin.Any>(
    self: Effect.Effect<A, E, R>,
    plugin: Plugin,
  ): Registered<A, E, R, Plugin> =>
    Effect.gen(function* () {
      const handlers = yield* self;

      // SAFETY: `asEffect` yields the plugin's handler and requires exactly its `R`.
      const handler = yield* plugin.asEffect() as Effect.Effect<
        EventPlugin.OnResponse<ProduceOf<Plugin>>,
        PluginError,
        RequirementOf<Plugin>
      >;

      return [...handlers, handler] as const;
    }).pipe(
      Effect.provide(
        // SAFETY: `toContext` provides exactly the plugin's produced extension requirements.
        EventExtensionKit.toContext(plugin.produce) as Layer.Layer<
          EventExtensionKit.Requirements<ProduceOf<Plugin>>
        >,
      ),
    ),
);
