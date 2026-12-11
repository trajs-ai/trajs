import { type ExtensionKits, type Session, type SessionFile } from "@trajs/core";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const PluginTypeId = "~trajs/harness/Plugin";

// A session part carries the values of the kits its reader declares, so a plugin
// reads the session through what it consumes and what it produces.
type Extkits<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = ExtensionKits.Merge<[Consume, Produce]>;

// A toolkit only runs once its handlers are provided, so producing through a kit
// declares them as a requirement the same way the toolkit itself does.
type ToolkitHandlers<Extkits extends ExtensionKits.Any> = Effect.Services<Extkits["toolkit"]>;

// A plugin handles one session, answering with the parts of its produce kit. A
// tool call needs the toolkit's handlers, so the author's handler states them and
// the one yielding a plugin gives back needs nothing.
export type OnResponse<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<Extkits<Consume, Produce>>,
  turn: ReadonlyArray<Session.SessionParts<Extkits<Consume, Produce>>>,
) => Effect.Effect<ReadonlyArray<Session.SessionParts<Produce>>, PluginError, R>;

// A plugin holds the handler its author wrote, and yields it with the toolkit's
// handlers bound, so the requirements of building it are the requirements of
// yielding it.
export class Plugin<
  Pkg extends string,
  Id extends string,
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> extends Effectable.Class<
  OnResponse<Consume, Produce>,
  PluginError,
  R | ToolkitHandlers<Produce>
> {
  readonly [PluginTypeId]: typeof PluginTypeId = PluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly consume: Consume;
  readonly produce: Produce;
  readonly onResponse: Effect.Effect<
    OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
    PluginError,
    R
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly consume: Consume;
    readonly produce: Produce;
    readonly onResponse: Effect.Effect<
      OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
      PluginError,
      R
    >;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.consume = options.consume;
    this.produce = options.produce;
    this.onResponse = options.onResponse;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    OnResponse<Consume, Produce>,
    PluginError,
    R | ToolkitHandlers<Produce>
  > {
    const { onResponse } = this;

    return Effect.all([onResponse, Effect.context<ToolkitHandlers<Produce>>()]).pipe(
      // The toolkit's handlers are bound here, so a tool call inside the handler
      // needs nothing once the plugin is yielded.
      Effect.map(
        ([handler, handlers]) =>
          (session, turn) =>
            handler(session, turn).pipe(Effect.provideContext(handlers)),
      ),
    );
  }
}

export type Any = Plugin<string, string, any, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  consume: Consume,
  produce: Produce,
  options: {
    readonly onResponse: Effect.Effect<
      OnResponse<Consume, Produce, ToolkitHandlers<Produce>>,
      PluginError,
      RHandler
    >;
  },
): Plugin<Pkg, Id, Consume, Produce, RHandler> =>
  new Plugin<Pkg, Id, Consume, Produce, RHandler>({
    packageName,
    id,
    consume,
    produce,
    ...options,
  });
