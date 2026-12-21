import {
  ExtensionKits,
  TrajectoryError,
  type Event,
  type EventExtensionKit,
  type Prompt,
  type SessionFile,
} from "@trajs/core";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const EventPluginTypeId = "~trajs/harness/EventPlugin";

export type Produced<Produce extends EventExtensionKit.Any> = ExtensionKits.FromEvent<Produce>;

export type MapHistory = (history: Prompt.Prompt) => Prompt.Prompt;

type EventResult<Produce extends EventExtensionKit.Any> = Readonly<{
  prompt?: Prompt.Prompt;
  modelId?: string;
  events?: ReadonlyArray<Event.Event<Produce["exts"][number]>>;
  history?: Prompt.Prompt | MapHistory;
}>;

export type OnResponse<Produce extends EventExtensionKit.Any> = (
  session: SessionFile.UnknownSessionFile<TrajectoryError>,
) => Effect.Effect<EventResult<Produce>, PluginError>;

export type AnyOnResponse = OnResponse<EventExtensionKit.Any>;

type OnResponseEffect<Produce extends EventExtensionKit.Any, R = never> = Effect.Effect<
  OnResponse<Produce>,
  PluginError,
  R
>;

export class EventPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends EventExtensionKit.Any,
  R = never,
> extends Effectable.Class<OnResponse<Produce>, PluginError, R> {
  readonly [EventPluginTypeId]: typeof EventPluginTypeId = EventPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly onResponse: OnResponseEffect<Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly onResponse: OnResponseEffect<Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.onResponse = options.onResponse;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<OnResponse<Produce>, PluginError, R> {
    const { onResponse } = this;

    return Effect.all([onResponse, Effect.context<R>()]).pipe(
      Effect.map(
        ([handler, context]) =>
          (session) =>
            handler(session).pipe(Effect.provideContext(context)),
      ),
    );
  }
}

export type Any = EventPlugin<string, string, EventExtensionKit.Any, any>;

export type ProduceOf<Plugin> =
  Plugin extends EventPlugin<any, any, infer Produce extends EventExtensionKit.Any, any>
    ? Produce
    : never;

export type RequirementOf<Plugin> = Plugin extends EventPlugin<any, any, any, infer R> ? R : never;

export type OnResponseOf<Plugin> = OnResponse<ProduceOf<Plugin>>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Produce extends EventExtensionKit.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly onResponse: OnResponseEffect<Produce, RHandler>;
  },
): EventPlugin<Pkg, Id, Produce, RHandler> =>
  new EventPlugin({
    packageName,
    id,
    produce,
    onResponse: options.onResponse,
  });
