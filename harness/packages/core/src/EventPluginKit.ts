import { EventExtensionKit, Prompt, SessionFile, SessionStream } from "@trajs/core";
import { Effect, Effectable } from "effect";
import { dual } from "effect/Function";

import * as EventPlugin from "#/EventPlugin.ts";
import type { PluginError } from "#/PluginError.ts";

const mergeOnResponse =
  (onResponses: ReadonlyArray<EventPlugin.AnyOnResponse>): EventPlugin.AnyOnResponse =>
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

      let history = yield* SessionFile.asStream(session).pipe(SessionStream.toPrompt);

      for (const response of responses) {
        if (response.history === undefined) continue;

        history = Prompt.isPrompt(response.history) ? response.history : response.history(history);
      }

      return { prompt, modelId, events, history };
    });

export type Any = EventPluginKit<EventExtensionKit.Any, any>;

type Producing = { readonly produce: EventExtensionKit.Any };

type MergedProduce<Entries extends ReadonlyArray<Producing>> = EventExtensionKit.Merged<{
  readonly [Index in keyof Entries]: Entries[Index]["produce"];
}>;

type RequirementOfKit<Kit> = Kit extends EventPluginKit<EventExtensionKit.Any, infer R> ? R : never;

type MergedRequirement<Kits extends ReadonlyArray<Any>> = RequirementOfKit<Kits[number]>;

export class EventPluginKit<
  Produce extends EventExtensionKit.Any = EventExtensionKit.Empty,
  R = never,
> extends Effectable.Class<EventPlugin.AnyOnResponse, PluginError, R> {
  readonly produce: Produce;
  readonly plugins: ReadonlyArray<EventPlugin.Any>;

  constructor(produce: Produce, plugins: ReadonlyArray<EventPlugin.Any> = []) {
    super();

    this.produce = produce;
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<EventPlugin.AnyOnResponse, PluginError, R> {
    const { plugins } = this;

    return Effect.forEach(plugins, (plugin) =>
      // SAFETY: every registered plugin's requirements are part of this kit's `R`.
      (plugin as EventPlugin.EventPlugin<string, string, EventExtensionKit.Any, R>).asEffect(),
    ).pipe(Effect.map(mergeOnResponse));
  }
}

const makeKit = <Produce extends EventExtensionKit.Any, R>(
  produce: EventExtensionKit.Any,
  plugins: ReadonlyArray<EventPlugin.Any>,
): EventPluginKit<Produce, R> =>
  // SAFETY: callers derive `Produce` and `R` from the registered `plugins`.
  new EventPluginKit<Produce, R>(produce as Produce, plugins);

export const make = <const Plugins extends ReadonlyArray<EventPlugin.Any>>(
  ...plugins: Plugins
): EventPluginKit<MergedProduce<Plugins>, EventPlugin.RequirementOf<Plugins[number]>> =>
  makeKit<MergedProduce<Plugins>, EventPlugin.RequirementOf<Plugins[number]>>(
    EventExtensionKit.merge(...plugins.map((plugin) => plugin.produce)),
    plugins,
  );

export const empty: EventPluginKit<EventExtensionKit.Empty> = make();

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): EventPluginKit<MergedProduce<Kits>, MergedRequirement<Kits>> =>
  makeKit<MergedProduce<Kits>, MergedRequirement<Kits>>(
    EventExtensionKit.merge(...kits.map((kit) => kit.produce)),
    kits.flatMap((kit) => kit.plugins),
  );

export const register: {
  <Plugin extends EventPlugin.Any>(
    plugin: Plugin,
  ): <Produce extends EventExtensionKit.Any, R>(
    self: EventPluginKit<Produce, R>,
  ) => EventPluginKit<
    EventExtensionKit.Merged<[Produce, EventPlugin.ProduceOf<Plugin>]>,
    R | EventPlugin.RequirementOf<Plugin>
  >;
  <Produce extends EventExtensionKit.Any, R, Plugin extends EventPlugin.Any>(
    self: EventPluginKit<Produce, R>,
    plugin: Plugin,
  ): EventPluginKit<
    EventExtensionKit.Merged<[Produce, EventPlugin.ProduceOf<Plugin>]>,
    R | EventPlugin.RequirementOf<Plugin>
  >;
} = dual(
  2,
  <Produce extends EventExtensionKit.Any, R, Plugin extends EventPlugin.Any>(
    self: EventPluginKit<Produce, R>,
    plugin: Plugin,
  ): EventPluginKit<
    EventExtensionKit.Merged<[Produce, EventPlugin.ProduceOf<Plugin>]>,
    R | EventPlugin.RequirementOf<Plugin>
  > =>
    makeKit<
      EventExtensionKit.Merged<[Produce, EventPlugin.ProduceOf<Plugin>]>,
      R | EventPlugin.RequirementOf<Plugin>
    >(EventExtensionKit.merge(self.produce, plugin.produce), [...self.plugins, plugin]),
);
