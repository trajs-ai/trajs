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

// The empty kits stand in for the ones a plugin does not produce.
type Produced<Produce extends EventExtensionKit.Any> = Extkits<
  typeof ExtensionKits.empty.toolkit,
  Produce,
  typeof ExtensionKits.empty.metric,
  typeof ExtensionKits.empty.extra
>;

// A session part carries the values of the kits its reader declares.
type SessionView<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
> = ExtensionKits.Merge<[Consume, Produced<Produce>]>;

// `mapPrompt` rewrites history before `prompt` is appended, and only `prompt`
// asks the harness for another turn.
type EventResult<Produce extends EventExtensionKit.Any> = {
  readonly mapPrompt?: (prompt: Prompt.Prompt) => Prompt.Prompt;
  readonly prompt?: Prompt.Prompt;
  readonly events?: ReadonlyArray<Event.Event<Produce["exts"][keyof Produce["exts"]]>>;
};

export type OnResponse<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<SessionView<Consume, Produce>>,
) => Effect.Effect<EventResult<Produce>, PluginError, R>;

// An author writes the handler as an effect, because building it may need
// services, which yielding the plugin provides.
type OnResponseEffect<
  Consume extends ExtensionKits.Any,
  Produce extends EventExtensionKit.Any,
  R = never,
> = Effect.Effect<OnResponse<Consume, Produce, R>, PluginError, R>;

// A plugin holds the handler its author wrote, and yields it with the services
// it reads bound, so the requirements of building it are the requirements of
// yielding it.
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
      // The services the handler reads are bound here, so handling a session
      // needs nothing once the plugin is yielded.
      Effect.map(
        ([handler, context]) =>
          (session: SessionFile.SessionFile<SessionView<Consume, Produce>>) =>
            handler(session).pipe(Effect.provideContext(context)),
      ),
    );
  }
}

export type Any = EventPlugin<string, string, EventExtensionKit.Any, ExtensionKits.Any, any>;

// A plugin declares the event kit it produces, and the kit it reads only when it
// reads one, so a declaration names `consume` only when it consumes something.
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
