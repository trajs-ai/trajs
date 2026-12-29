import type { VersionedSchema } from "@trajs/utils";
import { Context, Effect, Effectable, Layer } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as ResponseExtension from "#/ResponseExtension.ts";
import type * as Session from "#/Session.ts";
import type * as Trajectory from "#/Trajectory.ts";

export const ResponsePluginTypeId = "~trajs/core/ResponsePlugin";

type DataOf<Schema> = Schema extends VersionedSchema.Any ? Schema["Type"] : never;

export type Handlers<Ext extends ResponseExtension.Any, R = never> = {
  readonly [Kind in keyof Ext["response"]]: (
    trajectory: Trajectory.UnknownTrajectory,
    part: Session.AnyResponsePart["response"],
  ) => Effect.Effect<DataOf<Ext["response"][Kind]>, PluginError, R>;
};

export type OnResponse<
  Ext extends ResponseExtension.Any,
  Kind extends keyof Ext["response"],
  R = never,
> = Handlers<Ext, R>[Kind];

type HandlersEffect<Ext extends ResponseExtension.Any, R = never> = Effect.Effect<
  Handlers<Ext, R>,
  PluginError,
  R
>;

export interface Handler<Pkg extends string, Id extends string, Ext extends ResponseExtension.Any> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly extension: Ext;
}

export class ResponsePlugin<
  Pkg extends string,
  Id extends string,
  Ext extends ResponseExtension.Any,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<Handlers<Ext, DependencyServices<Deps>>, never, Handler<Pkg, Id, Ext>> {
  readonly [ResponsePluginTypeId]: typeof ResponsePluginTypeId = ResponsePluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Ext;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Ext>,
    HandlersEffect<Ext, DependencyServices<Deps>>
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
      HandlersEffect<Ext, DependencyServices<Deps>>
    >(`${ResponsePluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Handlers<Ext, DependencyServices<Deps>>, never, Handler<Pkg, Id, Ext>> {
    const { handler, produce } = this;

    return Effect.map(handler, (handlers) => {
      // SAFETY: `Object.keys` returns every kind declared in the extension's response schemas.
      const kinds = Object.keys(produce.response) as Array<keyof Ext["response"]>;

      const resolve =
        <Kind extends keyof Ext["response"]>(kind: Kind) =>
        (
          trajectory: Trajectory.UnknownTrajectory,
          part: Session.AnyResponsePart["response"],
        ): Effect.Effect<DataOf<Ext["response"][Kind]>, PluginError, DependencyServices<Deps>> =>
          handlers.pipe(Effect.flatMap((handlers) => handlers[kind](trajectory, part)));

      const resolved = kinds.map((kind) => [kind, resolve(kind)] as const);

      // SAFETY: every kind declared in the extension's response schemas receives its handler.
      return Object.fromEntries(resolved) as Handlers<Ext, DependencyServices<Deps>>;
    });
  }

  toHandlers(
    onResponse:
      | Handlers<Ext, DependencyServices<Deps>>
      | HandlersEffect<Ext, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Ext>>> {
    const { handler } = this;

    const effect: HandlersEffect<Ext, DependencyServices<Deps>> = Effect.isEffect(onResponse)
      ? onResponse
      : Effect.succeed(onResponse);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onResponse:
      | Handlers<Ext, DependencyServices<Deps>>
      | HandlersEffect<Ext, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Ext>> {
    return Layer.effectContext(this.toHandlers(onResponse));
  }
}

export type Any = ResponsePlugin<string, string, ResponseExtension.Any, Dependencies>;

export type ProduceOf<Plugin extends Any> = Plugin["produce"];

export type RequirementOf<Plugin extends Any> = Plugin["handler"]["Identifier"];

export type DependenciesOf<Plugin extends Any> = DependencyServices<Plugin["dependencies"]>;

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Ext extends ResponseExtension.Any,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    produce: Ext,
    options?: { readonly dependencies?: Deps },
  ): ResponsePlugin<Pkg, Id, Ext, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: { readonly dependencies?: Deps },
  ): <Ext extends ResponseExtension.Any>(produce: Ext) => ResponsePlugin<Pkg, Id, Ext, Deps>;
};

const makePlugin = <
  const Pkg extends string,
  const Id extends string,
  Ext extends ResponseExtension.Any,
  const Deps extends Dependencies = readonly [],
>(
  packageName: Pkg,
  id: Id,
  produce: Ext,
  options: { readonly dependencies?: Deps } = {},
): ResponsePlugin<Pkg, Id, Ext, Deps> => {
  const dependencies = options.dependencies ?? [];

  // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
  return new ResponsePlugin({
    packageName,
    id,
    produce,
    dependencies: dependencies as Deps,
  });
};

// SAFETY: overloads distinguish a `ResponseExtension` produced from an options object by its `tag`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: ResponseExtension.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "tag" in third) {
    return makePlugin(packageName, id, third, options);
  }

  return <Ext extends ResponseExtension.Any>(produce: Ext) =>
    makePlugin(packageName, id, produce, third);
}) as Make;
