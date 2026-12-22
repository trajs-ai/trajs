import { Tool, Toolkit, type ToolExtension, type ToolExtensionKit } from "@trajs/core";
import { Context, Effect, Effectable, Layer } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";

export const ToolPluginTypeId = "~trajs/harness/ToolPlugin";

type ExtsOf<Produce extends ToolExtensionKit.Any> = Produce["exts"][keyof Produce["exts"]];

export type ToolOf<
  Ext extends ToolExtension.Any,
  Deps extends Dependencies = readonly [],
> = Tool.Tool<
  Ext["id"],
  {
    readonly parameters: Ext["parameters"];
    readonly success: Ext["success"];
    readonly failure: Ext["failure"];
    readonly failureMode: Ext["failureMode"];
  },
  DependencyServices<Deps>
>;

export type ToolsOf<
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> = {
  readonly [Ext in ExtsOf<Produce> as Ext["id"]]: ToolOf<Ext, Deps>;
};

export type ToolkitOf<
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> = Toolkit.Toolkit<ToolsOf<Produce, Deps>>;

const toTool = (ext: ToolExtension.Any, dependencies: Dependencies): Tool.Any =>
  Tool.make(ext.id, {
    description: ext.description,
    failureMode: ext.failureMode,
    parameters: ext.parameters,
    success: ext.success,
    failure: ext.failure,
    dependencies: [...dependencies],
  });

const toolkitOf = <Produce extends ToolExtensionKit.Any, Deps extends Dependencies>(
  produce: Produce,
  dependencies: Deps,
): ToolkitOf<Produce, Deps> => {
  const tools = Object.values(produce.exts).map((ext) => toTool(ext, dependencies));

  // SAFETY: every extension becomes a tool keyed by its `id`, matching `ToolsOf`.
  return Toolkit.make(...tools) as any;
};

export type ToolHandler<
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
  R = never,
> = (
  toolkit: ToolkitOf<Produce, Deps>,
) => Effect.Effect<Toolkit.HandlersFrom<ToolsOf<Produce, Deps>>, PluginError, R>;

type ToolHandlerEffect<
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies,
  R = never,
> = Effect.Effect<ToolHandler<Produce, Deps, R>, PluginError, R>;

export interface Handler<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
}

export class ToolPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  Toolkit.WithHandler<ToolsOf<Produce, Deps>>,
  PluginError,
  Handler<Pkg, Id, Produce> | DependencyServices<Deps>
> {
  readonly [ToolPluginTypeId]: typeof ToolPluginTypeId = ToolPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly dependencies: Deps;
  readonly toolkit: ToolkitOf<Produce, Deps>;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Produce>,
    ToolHandlerEffect<Produce, Deps, DependencyServices<Deps>>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly dependencies: Deps;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.dependencies = options.dependencies;
    this.toolkit = toolkitOf(options.produce, options.dependencies);
    this.handler = Context.Service<
      Handler<Pkg, Id, Produce>,
      ToolHandlerEffect<Produce, Deps, DependencyServices<Deps>>
    >(`${ToolPluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    Toolkit.WithHandler<ToolsOf<Produce, Deps>>,
    PluginError,
    Handler<Pkg, Id, Produce> | DependencyServices<Deps>
  > {
    const { toolkit, handler } = this;

    return handler.pipe(
      Effect.flatMap((onToolkit) =>
        Effect.all([onToolkit, Effect.context<DependencyServices<Deps>>()]),
      ),
      Effect.flatMap(([onToolkit, context]) =>
        toolkit
          .toHandlers(onToolkit(toolkit).pipe(Effect.provideContext(context)))
          .pipe(Effect.flatMap((handlers) => toolkit.pipe(Effect.provideContext(handlers)))),
      ),
    );
  }

  toHandlers(
    onToolkit:
      | ToolHandler<Produce, Deps, DependencyServices<Deps>>
      | ToolHandlerEffect<Produce, Deps, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Produce>>> {
    const { handler } = this;

    const effect: ToolHandlerEffect<Produce, Deps, DependencyServices<Deps>> = Effect.isEffect(
      onToolkit,
    )
      ? onToolkit
      : Effect.succeed(onToolkit);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onToolkit:
      | ToolHandler<Produce, Deps, DependencyServices<Deps>>
      | ToolHandlerEffect<Produce, Deps, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Produce>> {
    return Layer.effectContext(this.toHandlers(onToolkit));
  }
}

export type Any = ToolPlugin<string, string, ToolExtensionKit.Any, any>;

export type ProduceOf<Plugin> =
  Plugin extends ToolPlugin<any, any, infer Produce extends ToolExtensionKit.Any, any>
    ? Produce
    : never;

export type RequirementOf<Plugin> =
  Plugin extends ToolPlugin<infer Pkg, infer Id, infer Produce, infer Deps extends Dependencies>
    ? Handler<Pkg, Id, Produce> | DependencyServices<Deps>
    : never;

export type ToolHandlerOf<Plugin> =
  Plugin extends ToolPlugin<
    any,
    any,
    infer Produce extends ToolExtensionKit.Any,
    infer Deps extends Dependencies
  >
    ? ToolHandler<Produce, Deps>
    : never;

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Produce extends ToolExtensionKit.Any,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    produce: Produce,
    options?: { readonly dependencies?: Deps },
  ): ToolPlugin<Pkg, Id, Produce, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: { readonly dependencies?: Deps },
  ): <Produce extends ToolExtensionKit.Any>(produce: Produce) => ToolPlugin<Pkg, Id, Produce, Deps>;
};

const makePlugin = <
  const Pkg extends string,
  const Id extends string,
  Produce extends ToolExtensionKit.Any,
  const Deps extends Dependencies = readonly [],
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: { readonly dependencies?: Deps } = {},
): ToolPlugin<Pkg, Id, Produce, Deps> => {
  const dependencies = options.dependencies ?? [];

  // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
  return new ToolPlugin({
    packageName,
    id,
    produce,
    dependencies: dependencies as Deps,
  });
};

// SAFETY: overloads distinguish a `ToolExtensionKit` produced from an options object by its `exts`.
export const make: Make = ((
  packageName: string,
  id: string,
  third?: ToolExtensionKit.Any | { readonly dependencies?: Dependencies },
  options?: { readonly dependencies?: Dependencies },
) => {
  if (third !== undefined && "exts" in third) {
    return makePlugin(packageName, id, third, options);
  }

  return <Produce extends ToolExtensionKit.Any>(produce: Produce) =>
    makePlugin(packageName, id, produce, third);
}) as Make;
