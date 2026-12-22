import type {
  EventExtension,
  EventExtensionKit,
  ExtensionKits,
  Prompt,
  SessionFile,
} from "@trajs/core";
import { Context, Effect, Effectable, Layer } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";

export const EventPluginTypeId = "~trajs/harness/EventPlugin";

type EventExtensionKitOf<Ext extends EventExtension.Any> = EventExtensionKit.Merged<
  [{ readonly exts: { readonly [Tag in Ext["tag"]]: Ext } }]
>;

export type Produced<Ext extends EventExtension.Any> = ExtensionKits.FromEvent<
  EventExtensionKitOf<Ext>
>;

export type MapHistory = (history: Prompt.Prompt) => Prompt.Prompt;

type EventResult<Ext extends EventExtension.Any> = Readonly<{
  prompt?: Prompt.Prompt;
  modelId?: string;
  events?: ReadonlyArray<EventExtension.Event<Ext>>;
  history?: Prompt.Prompt | MapHistory;
}>;

export type OnResponse<Ext extends EventExtension.Any, R = never> = (
  session: SessionFile.UnknownSessionFile,
) => Effect.Effect<EventResult<Ext>, PluginError, R>;

export type AnyOnResponse = OnResponse<EventExtension.Any>;

type OnResponseEffect<Ext extends EventExtension.Any, R = never> = Effect.Effect<
  OnResponse<Ext, R>,
  PluginError,
  R
>;

export interface Handler<Pkg extends string, Id extends string, Ext extends EventExtension.Any> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly extension: Ext;
}

export class EventPlugin<
  Pkg extends string,
  Id extends string,
  Ext extends EventExtension.Any,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  OnResponse<Ext>,
  PluginError,
  Handler<Pkg, Id, Ext> | DependencyServices<Deps>
> {
  readonly [EventPluginTypeId]: typeof EventPluginTypeId = EventPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Ext;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Ext>,
    OnResponseEffect<Ext, DependencyServices<Deps>>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Ext;
    readonly dependencies: Deps;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.dependencies = options.dependencies;
    this.handler = Context.Service<
      Handler<Pkg, Id, Ext>,
      OnResponseEffect<Ext, DependencyServices<Deps>>
    >(`${EventPluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    OnResponse<Ext>,
    PluginError,
    Handler<Pkg, Id, Ext> | DependencyServices<Deps>
  > {
    const { handler } = this;

    return handler.pipe(
      Effect.flatMap((onResponse) =>
        Effect.all([onResponse, Effect.context<DependencyServices<Deps>>()]),
      ),
      Effect.map(
        ([onResponse, context]) =>
          (session: SessionFile.UnknownSessionFile) =>
            onResponse(session).pipe(Effect.provideContext(context)),
      ),
    );
  }

  toHandlers(
    onResponse:
      | OnResponse<Ext, DependencyServices<Deps>>
      | OnResponseEffect<Ext, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Ext>>> {
    const { handler } = this;

    const effect: OnResponseEffect<Ext, DependencyServices<Deps>> = Effect.isEffect(onResponse)
      ? onResponse
      : Effect.succeed(onResponse);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onResponse:
      | OnResponse<Ext, DependencyServices<Deps>>
      | OnResponseEffect<Ext, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Ext>> {
    return Layer.effectContext(this.toHandlers(onResponse));
  }
}

export type Any = EventPlugin<string, string, EventExtension.Any, any>;

export type ProduceOf<Plugin> =
  Plugin extends EventPlugin<any, any, infer Ext extends EventExtension.Any, any> ? Ext : never;

export type RequirementOf<Plugin> =
  Plugin extends EventPlugin<infer Pkg, infer Id, infer Ext, infer Deps extends Dependencies>
    ? Handler<Pkg, Id, Ext> | DependencyServices<Deps>
    : never;

export type OnResponseOf<Plugin> = OnResponse<ProduceOf<Plugin>>;

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Ext extends EventExtension.Any,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    produce: Ext,
    options?: { readonly dependencies?: Deps },
  ): EventPlugin<Pkg, Id, Ext, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: { readonly dependencies?: Deps },
  ): <Ext extends EventExtension.Any>(produce: Ext) => EventPlugin<Pkg, Id, Ext, Deps>;
};

const makePlugin = <
  const Pkg extends string,
  const Id extends string,
  Ext extends EventExtension.Any,
  const Deps extends Dependencies = readonly [],
>(
  packageName: Pkg,
  id: Id,
  produce: Ext,
  options: { readonly dependencies?: Deps } = {},
): EventPlugin<Pkg, Id, Ext, Deps> => {
  const dependencies = options.dependencies ?? [];

  // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
  return new EventPlugin({
    packageName,
    id,
    produce,
    dependencies: dependencies as Deps,
  });
};

// SAFETY: overloads distinguish an `EventExtension` produced from an options object by its `tag`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: EventExtension.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "tag" in third) {
    return makePlugin(packageName, id, third, options);
  }

  return <Ext extends EventExtension.Any>(produce: Ext) =>
    makePlugin(packageName, id, produce, third);
}) as Make;
