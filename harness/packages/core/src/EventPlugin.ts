import {
  ExtensionKits,
  type Event,
  type EventExtensionKit,
  type Prompt,
  type SessionFile,
} from "@trajs/core";
import type { ExtensionKits as Extkits } from "@trajs/core/ExtensionKits";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const EventPluginTypeId = "~trajs/harness/EventPlugin";

type Produced<Produce extends EventExtensionKit.Any> = Extkits<
  typeof ExtensionKits.empty.toolkit,
  Produce,
  typeof ExtensionKits.empty.metric,
  typeof ExtensionKits.empty.extra
>;

type SessionView<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
> = ExtensionKits.Merge<[Consume, Produced<Produce>]>;

type EventResult<Produce extends EventExtensionKit.Any> = {
  readonly prompt?: Prompt.Prompt;
  readonly events?: ReadonlyArray<Event.Event<Produce["exts"][keyof Produce["exts"]]>>;
  readonly mapHistory?: (history: Prompt.Prompt) => Prompt.Prompt;
};

export type OnResponse<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<SessionView<Consume, Produce>>,
) => Effect.Effect<EventResult<Produce>, PluginError, R>;

type OnResponseEffect<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
  R = never,
> = Effect.Effect<OnResponse<Consume, Produce, R>, PluginError, R>;

export class EventPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends EventExtensionKit.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  R = never,
> extends Effectable.Class<OnResponse<Consume, Produce>, PluginError, R> {
  readonly [EventPluginTypeId]: typeof EventPluginTypeId = EventPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly consume: Consume;
  readonly onResponse: OnResponseEffect<Consume, Produce, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly consume: Consume;
    readonly onResponse: OnResponseEffect<Consume, Produce, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.consume = options.consume;
    this.onResponse = options.onResponse;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<OnResponse<Consume, Produce>, PluginError, R> {
    const { onResponse } = this;

    return Effect.all([onResponse, Effect.context<R>()]).pipe(
      Effect.map(
        ([handler, context]) =>
          (session: SessionFile.SessionFile<SessionView<Consume, Produce>>) =>
            handler(session).pipe(Effect.provideContext(context)),
      ),
    );
  }
}

export type Any = EventPlugin<string, string, EventExtensionKit.Any, ExtensionKits.Any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Produce extends EventExtensionKit.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly consume?: Consume;
    readonly onResponse: OnResponseEffect<Consume, Produce, RHandler>;
  },
): EventPlugin<Pkg, Id, Produce, Consume, RHandler> =>
  new EventPlugin({
    packageName,
    id,
    produce,
    // SAFETY: an omitted consume kit merges no key, so the empty kit stands in
    // for any `Consume` a declaration leaves out.
    consume: (options.consume ?? ExtensionKits.empty) as Consume,
    onResponse: options.onResponse,
  });
