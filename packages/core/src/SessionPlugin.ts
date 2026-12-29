import type { VersionedSchema } from "@trajs/utils";
import { Context, Effect, Effectable, Layer } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";
import type * as SessionExtension from "#/SessionExtension.ts";
import type * as Trajectory from "#/Trajectory.ts";

export const SessionPluginTypeId = "~trajs/core/SessionPlugin";

type DataOf<Schema> = Schema extends VersionedSchema.Any ? Schema["Type"] : never;

export type CreateSession<Ext extends SessionExtension.Any, R = never> = (
  trajectory: Trajectory.UnknownTrajectory,
  context: SessionExtension.SessionMeta,
) => Effect.Effect<DataOf<Ext["session"]>, PluginError, R>;

type CreateSessionEffect<Ext extends SessionExtension.Any, R = never> = Effect.Effect<
  CreateSession<Ext, R>,
  PluginError,
  R
>;

export interface Handler<Pkg extends string, Id extends string, Ext extends SessionExtension.Any> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly extension: Ext;
}

export class SessionPlugin<
  Pkg extends string,
  Id extends string,
  Ext extends SessionExtension.Any,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  CreateSession<Ext, DependencyServices<Deps>>,
  never,
  Handler<Pkg, Id, Ext>
> {
  readonly [SessionPluginTypeId]: typeof SessionPluginTypeId = SessionPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Ext;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Ext>,
    CreateSessionEffect<Ext, DependencyServices<Deps>>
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
      CreateSessionEffect<Ext, DependencyServices<Deps>>
    >(`${SessionPluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    CreateSession<Ext, DependencyServices<Deps>>,
    never,
    Handler<Pkg, Id, Ext>
  > {
    const { handler } = this;

    return Effect.map(
      handler,
      (createSession) => (trajectory: Trajectory.UnknownTrajectory, context) =>
        createSession.pipe(Effect.flatMap((createSession) => createSession(trajectory, context))),
    );
  }

  toHandlers(
    onCreateSession:
      | CreateSession<Ext, DependencyServices<Deps>>
      | CreateSessionEffect<Ext, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Ext>>> {
    const { handler } = this;

    const effect: CreateSessionEffect<Ext, DependencyServices<Deps>> = Effect.isEffect(
      onCreateSession,
    )
      ? onCreateSession
      : Effect.succeed(onCreateSession);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onCreateSession:
      | CreateSession<Ext, DependencyServices<Deps>>
      | CreateSessionEffect<Ext, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Ext>> {
    return Layer.effectContext(this.toHandlers(onCreateSession));
  }
}

export type Any = SessionPlugin<string, string, SessionExtension.Any, Dependencies>;

export type ProduceOf<Plugin extends Any> = Plugin["produce"];

export type RequirementOf<Plugin extends Any> = Plugin["handler"]["Identifier"];

export type CreateSessionOf<Plugin extends Any> = CreateSession<
  ProduceOf<Plugin>,
  DependenciesOf<Plugin>
>;

export type DependenciesOf<Plugin extends Any> = DependencyServices<Plugin["dependencies"]>;

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Ext extends SessionExtension.Any,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    produce: Ext,
    options?: { readonly dependencies?: Deps },
  ): SessionPlugin<Pkg, Id, Ext, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: { readonly dependencies?: Deps },
  ): <Ext extends SessionExtension.Any>(produce: Ext) => SessionPlugin<Pkg, Id, Ext, Deps>;
};

const makePlugin = <
  const Pkg extends string,
  const Id extends string,
  Ext extends SessionExtension.Any,
  const Deps extends Dependencies = readonly [],
>(
  packageName: Pkg,
  id: Id,
  produce: Ext,
  options: { readonly dependencies?: Deps } = {},
): SessionPlugin<Pkg, Id, Ext, Deps> => {
  const dependencies = options.dependencies ?? [];

  // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
  return new SessionPlugin({
    packageName,
    id,
    produce,
    dependencies: dependencies as Deps,
  });
};

// SAFETY: overloads distinguish a `SessionExtension` produced from an options object by its `tag`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: SessionExtension.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "tag" in third) {
    return makePlugin(packageName, id, third, options);
  }

  return <Ext extends SessionExtension.Any>(produce: Ext) =>
    makePlugin(packageName, id, produce, third);
}) as Make;
