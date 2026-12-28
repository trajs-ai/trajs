import { Context, Effect, Effectable, Layer } from "effect";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";
import * as Tool from "#/Tool.ts";
import type * as ToolExtension from "#/ToolExtension.ts";
import type * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import * as Toolkit from "#/Toolkit.ts";

export const ToolPluginTypeId = "~trajs/core/ToolPlugin";

type ExtsOf<Produce extends ToolExtensionKit.Any> = Produce["exts"][keyof Produce["exts"]];

type ToolName<
  Pkg extends string,
  Id extends string,
  Ext extends ToolExtension.Any,
> = `${Pkg}/${Id}/${Ext["id"]}`;

export type ToolOf<
  Pkg extends string,
  Id extends string,
  Ext extends ToolExtension.Any,
  Deps extends Dependencies = readonly [],
> = Tool.Tool<
  ToolName<Pkg, Id, Ext>,
  {
    readonly parameters: Ext["parameters"];
    readonly success: Ext["success"];
    readonly failure: Ext["failure"];
    readonly failureMode: Ext["failureMode"];
  },
  DependencyServices<Deps>
>;

export type ToolsOf<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> = {
  readonly [Ext in ExtsOf<Produce> as ToolName<Pkg, Id, Ext>]: ToolOf<Pkg, Id, Ext, Deps>;
};

export type ToolkitOf<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
> = Toolkit.Toolkit<ToolsOf<Pkg, Id, Produce, Deps>>;

const toTool = (tag: string, ext: ToolExtension.Any, dependencies: Dependencies): Tool.Any =>
  Tool.make(`${tag}/${ext.id}`, {
    description: ext.description,
    failureMode: ext.failureMode,
    parameters: ext.parameters,
    success: ext.success,
    failure: ext.failure,
    dependencies: [...dependencies],
  });

const toolkitOf = <
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  dependencies: Deps,
): ToolkitOf<Pkg, Id, Produce, Deps> => {
  const tag = `${packageName}/${id}`;
  const tools = Object.values(produce.exts).map((ext) => toTool(tag, ext, dependencies));

  // SAFETY: every extension becomes a tool keyed by its plugin-prefixed name, matching `ToolsOf`.
  return Toolkit.make(...tools) as any;
};

export type ToolHandler<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies = readonly [],
  R = never,
> = (
  toolkit: ToolkitOf<Pkg, Id, Produce, Deps>,
) => Effect.Effect<Toolkit.HandlersFrom<ToolsOf<Pkg, Id, Produce, Deps>>, PluginError, R>;

type ToolHandlerEffect<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies,
  R = never,
> = Effect.Effect<ToolHandler<Pkg, Id, Produce, Deps, R>, PluginError, R>;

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
  Toolkit.WithHandler<ToolsOf<Pkg, Id, Produce, Deps>>,
  PluginError,
  Handler<Pkg, Id, Produce> | DependencyServices<Deps>
> {
  readonly [ToolPluginTypeId]: typeof ToolPluginTypeId = ToolPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly dependencies: Deps;
  readonly toolkit: ToolkitOf<Pkg, Id, Produce, Deps>;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Produce>,
    ToolHandlerEffect<Pkg, Id, Produce, Deps, DependencyServices<Deps>>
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
    this.toolkit = toolkitOf(
      options.packageName,
      options.id,
      options.produce,
      options.dependencies,
    );
    this.handler = Context.Service<
      Handler<Pkg, Id, Produce>,
      ToolHandlerEffect<Pkg, Id, Produce, Deps, DependencyServices<Deps>>
    >(`${ToolPluginTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    Toolkit.WithHandler<ToolsOf<Pkg, Id, Produce, Deps>>,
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
      | ToolHandler<Pkg, Id, Produce, Deps, DependencyServices<Deps>>
      | ToolHandlerEffect<Pkg, Id, Produce, Deps, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Produce>>> {
    const { handler } = this;

    const effect: ToolHandlerEffect<
      Pkg,
      Id,
      Produce,
      Deps,
      DependencyServices<Deps>
    > = Effect.isEffect(onToolkit) ? onToolkit : Effect.succeed(onToolkit);

    return Effect.succeed(Context.make(handler, effect));
  }

  toLayer(
    onToolkit:
      | ToolHandler<Pkg, Id, Produce, Deps, DependencyServices<Deps>>
      | ToolHandlerEffect<Pkg, Id, Produce, Deps, DependencyServices<Deps>>,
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
    infer Pkg,
    infer Id,
    infer Produce extends ToolExtensionKit.Any,
    infer Deps extends Dependencies
  >
    ? ToolHandler<Pkg, Id, Produce, Deps>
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
