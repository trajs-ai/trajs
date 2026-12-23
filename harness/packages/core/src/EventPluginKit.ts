import { EventExtensionKit, type EventExtension, Prompt, Session, SessionFile } from "@trajs/core";
import { Context, Effect, Effectable } from "effect";
import { dual } from "effect/Function";

import * as EventPlugin from "#/EventPlugin.ts";

type ExtensionKitOf<Ext extends EventExtension.Any> = ReturnType<
  typeof EventExtensionKit.make<[Ext]>
>;

const mergeOnResponse =
  <R>(
    onResponses: ReadonlyArray<EventPlugin.OnResponse<EventExtension.Any, R>>,
  ): EventPlugin.OnResponse<EventExtension.Any, R> =>
  (session) =>
    Effect.gen(function* () {
      const responses = yield* Effect.forEach(onResponses, (onResponse) => onResponse(session));

      const prompt = responses.reduce(
        (merged, response) =>
          response.prompt === undefined ? merged : Prompt.concat(merged, response.prompt),
        Prompt.empty,
      );

      const events = responses.flatMap((response) => response.events ?? []);

      const modelId = responses.findLast((response) => response.modelId !== undefined)?.modelId;

      let history = yield* SessionFile.asStream(session).pipe(Session.toPrompt);

      for (const response of responses) {
        if (response.history === undefined) continue;

        history = Prompt.isPrompt(response.history) ? response.history : response.history(history);
      }

      return { prompt, modelId, events, history };
    });

export type Any = EventPluginKit<EventExtensionKit.Any, any>;

export type RequirementsOf<Plugins extends EventPlugin.Any> = EventPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends EventPlugin.Any> = EventPlugin.DependenciesOf<Plugins>;

export type OnResponseOf<Plugins extends EventPlugin.Any> = EventPlugin.OnResponse<
  EventExtension.Any,
  DependenciesOf<Plugins>
>;

type MergedPluginProduce<Plugins extends ReadonlyArray<EventPlugin.Any>> =
  EventExtensionKit.Merged<{
    readonly [Index in keyof Plugins]: ExtensionKitOf<EventPlugin.ProduceOf<Plugins[Index]>>;
  }>;

type Producing = { readonly produce: EventExtensionKit.Any };

type MergedProduce<Entries extends ReadonlyArray<Producing>> = EventExtensionKit.Merged<{
  readonly [Index in keyof Entries]: Entries[Index]["produce"];
}>;

type PluginsOfKit<Kit> =
  Kit extends EventPluginKit<EventExtensionKit.Any, infer Plugins> ? Plugins : never;

type MergedPlugins<Kits extends ReadonlyArray<Any>> = PluginsOfKit<Kits[number]>;

export class EventPluginKit<
  Produce extends EventExtensionKit.Any = EventExtensionKit.Empty,
  Plugins extends EventPlugin.Any = never,
> extends Effectable.Class<
  EventPlugin.OnResponse<EventExtension.Any, EventPlugin.DependenciesOf<Plugins>>,
  never,
  EventPlugin.RequirementOf<Plugins>
> {
  readonly produce: Produce;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(produce: Produce, plugins: ReadonlyArray<Plugins> = []) {
    super();

    this.produce = produce;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    EventPlugin.OnResponse<EventExtension.Any, EventPlugin.DependenciesOf<Plugins>>,
    never,
    EventPlugin.RequirementOf<Plugins>
  > {
    const { plugins } = this;

    return Effect.gen(function* () {
      const context = yield* Effect.context<EventPlugin.RequirementOf<Plugins>>();

      const onResponses = yield* Effect.forEach(plugins, (plugin) =>
        // SAFETY: every registered plugin's handler is part of this kit's `R`.
        (plugin as EventPlugin.Any).asEffect().pipe(
          // SAFETY: the kit context contains every registered plugin's handler.
          Effect.provideContext(context as Context.Context<EventPlugin.Handler<any, any, any>>),
        ),
      );

      return mergeOnResponse(onResponses);
    });
  }
}

const makeKit = <Produce extends EventExtensionKit.Any, Plugins extends EventPlugin.Any>(
  produce: EventExtensionKit.Any,
  plugins: ReadonlyArray<Plugins>,
): EventPluginKit<Produce, Plugins> =>
  // SAFETY: callers derive `Produce` and `Plugins` from the registered `plugins`.
  new EventPluginKit<Produce, Plugins>(produce as Produce, plugins);

export const make = <const Plugins extends ReadonlyArray<EventPlugin.Any>>(
  ...plugins: Plugins
): EventPluginKit<MergedPluginProduce<Plugins>, Plugins[number]> =>
  makeKit<MergedPluginProduce<Plugins>, Plugins[number]>(
    EventExtensionKit.merge(...plugins.map((plugin) => EventExtensionKit.make(plugin.produce))),
    plugins,
  );

export const empty: EventPluginKit<EventExtensionKit.Empty> = make();

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): EventPluginKit<MergedProduce<Kits>, MergedPlugins<Kits>> =>
  makeKit<MergedProduce<Kits>, MergedPlugins<Kits>>(
    EventExtensionKit.merge(...kits.map((kit) => kit.produce)),
    kits.flatMap((kit) => kit.plugins),
  );

export const register: {
  <Plugin extends EventPlugin.Any>(
    plugin: Plugin,
  ): <Produce extends EventExtensionKit.Any, Plugins extends EventPlugin.Any>(
    self: EventPluginKit<Produce, Plugins>,
  ) => EventPluginKit<
    EventExtensionKit.Merged<[Produce, ExtensionKitOf<EventPlugin.ProduceOf<Plugin>>]>,
    Plugins | Plugin
  >;
  <
    Produce extends EventExtensionKit.Any,
    Plugins extends EventPlugin.Any,
    Plugin extends EventPlugin.Any,
  >(
    self: EventPluginKit<Produce, Plugins>,
    plugin: Plugin,
  ): EventPluginKit<
    EventExtensionKit.Merged<[Produce, ExtensionKitOf<EventPlugin.ProduceOf<Plugin>>]>,
    Plugins | Plugin
  >;
} = dual(
  2,
  <
    Produce extends EventExtensionKit.Any,
    Plugins extends EventPlugin.Any,
    Plugin extends EventPlugin.Any,
  >(
    self: EventPluginKit<Produce, Plugins>,
    plugin: Plugin,
  ): EventPluginKit<
    EventExtensionKit.Merged<[Produce, ExtensionKitOf<EventPlugin.ProduceOf<Plugin>>]>,
    Plugins | Plugin
  > =>
    makeKit<
      EventExtensionKit.Merged<[Produce, ExtensionKitOf<EventPlugin.ProduceOf<Plugin>>]>,
      Plugins | Plugin
    >(EventExtensionKit.merge(self.produce, EventExtensionKit.make(plugin.produce)), [
      ...self.plugins,
      plugin,
    ]),
);
