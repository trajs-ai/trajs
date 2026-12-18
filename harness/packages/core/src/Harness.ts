import {
  type EventExtension,
  EventExtensionKit,
  type ExtensionKits,
  type ExtraExtension,
  type MetricExtension,
  type ProduceError,
  type Prompt,
  type ToolExtension,
  type TrajectoryFile,
} from "@trajs/core";
import { Chunk, Context, Effect, Layer } from "effect";
import { dual } from "effect/Function";

import type * as EventPlugin from "#/EventPlugin.ts";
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

type Extension = EventExtension.Any | ToolExtension.Any | MetricExtension.Any | ExtraExtension.Any;

declare const PluginRequiredTypeId: unique symbol;

export interface PluginRequired<Ext extends Extension> {
  readonly [PluginRequiredTypeId]: Ext;
}

type RequiredByPlugin<Ext extends Extension> = Ext extends Extension ? PluginRequired<Ext> : never;

export const pluginRequired = <Ext extends Extension>(extension: Ext) =>
  Context.Service<RequiredByPlugin<Ext>, Ext>(`${extension.tag}/${extension.kind}/PluginRequired`);

const pluginLayer = (kit: EventExtensionKit.Any) =>
  Layer.succeedContext(
    Context.mergeAll(...kit.exts.map((extension) => pluginRequired(extension).context(extension))),
  );

const Registrations = "~trajs/harness/Registrations";

type AnyPlugin<R> = EventPlugin.EventPlugin<string, string, EventExtensionKit.Any, R>;

type Handler = EventPlugin.OnResponse<EventExtensionKit.Any>;

type Handlers<E = unknown, R = unknown> = Effect.Effect<ReadonlyArray<Handler>, E, R>;

type RegisteredPlugins<P extends EventPlugin.Any> = {
  readonly [Registrations]: { readonly plugins: Chunk.Chunk<P> };
};

type Plugins<Self> = Self extends RegisteredPlugins<infer P> ? P : never;

type Provided<Plugin extends EventPlugin.Any> = RequiredByPlugin<
  EventPlugin.ProduceOf<Plugin>["exts"][number]
>;

type Registered<Self extends Handlers, Plugin extends EventPlugin.Any> = Self extends Handlers
  ? Plugin extends EventPlugin.Any
    ? Effect.Effect<
        readonly [...Effect.Success<Self>, EventPlugin.OnResponseOf<Plugin>],
        Effect.Error<Self> | PluginError,
        Exclude<
          Effect.Services<Self> | EventPlugin.RequirementOf<Plugin>,
          Provided<Plugins<Self> | Plugin>
        >
      > &
        RegisteredPlugins<Plugins<Self> | Plugin>
    : never
  : never;

export const empty: Effect.Effect<readonly [], never, never> = Effect.succeed([] as const);

export const register: {
  <Plugin extends EventPlugin.Any>(
    plugin: Plugin,
  ): <Self extends Handlers>(self: Self) => Registered<Self, Plugin>;
  <Self extends Handlers, Plugin extends EventPlugin.Any>(
    self: Self,
    plugin: Plugin,
  ): Registered<Self, Plugin>;
} = dual(
  2,
  <E, R, RInitial, RPlugin>(
    self: Handlers<E, R> & {
      readonly [Registrations]?: {
        readonly initial: Handlers<E, RInitial>;
        readonly plugins: Chunk.Chunk<AnyPlugin<RPlugin>>;
      };
    },
    plugin: AnyPlugin<RPlugin>,
  ) => {
    const previous = self[Registrations];
    const initial = previous?.initial ?? self;
    const plugins = previous ? previous.plugins.pipe(Chunk.append(plugin)) : Chunk.of(plugin);

    const build = Effect.suspend(() => {
      const kit = EventExtensionKit.merge(...Array.from(plugins, (plugin) => plugin.produce));

      return Effect.gen(function* () {
        const handlers = yield* initial;
        const added = yield* Effect.all(plugins);

        return [...handlers, ...added];
      }).pipe(Effect.provide(pluginLayer(kit)));
    });

    return Object.assign(build, { [Registrations]: { initial, plugins } });
  },
);
