import { Context, Effect, Effectable, Option } from "effect";

import type * as EventExtension from "#/EventExtension.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import type * as EventPlugin from "#/EventPlugin.ts";
import type { PluginError } from "#/PluginError.ts";
import * as Prompt from "#/Prompt.ts";
import * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";

type EventResult = Readonly<{
  events: ReadonlyArray<EventExtensionKit.AnyEvents>;
  prompt: Option.Option<Prompt.Prompt>;
  modelId: Option.Option<string>;
  history: Prompt.Prompt;
}>;

type OnResponse<R = never> = (
  session: SessionFile.UnknownSessionFile,
) => Effect.Effect<EventResult, PluginError, R>;

const mergeOnResponse =
  <R>(onResponses: ReadonlyArray<EventPlugin.OnResponse<EventExtension.Any, R>>): OnResponse<R> =>
  (session) =>
    Effect.gen(function* () {
      const responses = yield* Effect.forEach(onResponses, (onResponse) => onResponse(session));

      const prompt = responses.reduce<Option.Option<Prompt.Prompt>>((merged, response) => {
        const { prompt } = response;

        if (prompt === undefined) return merged;

        return Option.match(merged, {
          onNone: () => Option.some(prompt),
          onSome: (merged) => Option.some(Prompt.concat(merged, prompt)),
        });
      }, Option.none());

      const events = responses.map((response) => response.event);

      const modelId = Option.fromNullishOr(
        responses.findLast((response) => response.modelId !== undefined)?.modelId,
      );

      const history = responses.reduce(
        (history, response) => response.history?.(history) ?? history,
        yield* SessionFile.asStream(session).pipe(Session.toPrompt),
      );

      return { events, prompt, modelId, history };
    });

export type OnResponseOf<Plugins extends EventPlugin.Any> = OnResponse<
  EventPlugin.DependenciesOf<Plugins>
>;

export type RequirementsOf<Plugins extends EventPlugin.Any> = EventPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends EventPlugin.Any> = EventPlugin.DependenciesOf<Plugins>;

export type Any = EventPluginKit<any>;

type MergedProduce<Plugins extends EventPlugin.Any> = EventExtensionKit.FromArray<
  readonly [EventPlugin.ProduceOf<Plugins>]
>;

export class EventPluginKit<Plugins extends EventPlugin.Any> extends Effectable.Class<
  OnResponse<EventPlugin.DependenciesOf<Plugins>>,
  never,
  EventPlugin.RequirementOf<Plugins>
> {
  readonly produce: MergedProduce<Plugins>;
  readonly plugins: ReadonlyArray<Plugins>;

  constructor(plugins: ReadonlyArray<Plugins> = []) {
    super();

    this.produce = EventExtensionKit.make(...plugins.map((plugin) => plugin.produce));
    this.plugins = plugins;
  }

  asEffect(): Effect.Effect<
    OnResponse<EventPlugin.DependenciesOf<Plugins>>,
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

export const make = <const Plugins extends ReadonlyArray<EventPlugin.Any>>(
  ...plugins: Plugins
): EventPluginKit<Plugins[number]> =>
  // SAFETY: `Plugins` is the tuple of registered plugins, so its element union is `Plugins[number]`.
  new EventPluginKit<Plugins[number]>(plugins);

export const empty: EventPluginKit<never> = make();

type Merged<Kits extends ReadonlyArray<Any>> = Kits[number]["plugins"][number];

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): EventPluginKit<Merged<Kits>> =>
  // SAFETY: flattening the kits preserves the union of their plugins, matching `MergedPlugins`.
  new EventPluginKit<Merged<Kits>>(kits.flatMap((kit) => kit.plugins));
