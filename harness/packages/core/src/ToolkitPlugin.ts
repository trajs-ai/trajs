import { ToolExtensionKit, Toolkit } from "@trajs/core";
import { type Context, Effect, Effectable } from "effect";

type Dependency = Context.Key<any, any> | Context.Key<never, any>;

type Dependencies = ReadonlyArray<Dependency>;

type ToolHandlers<
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies,
> = Toolkit.HandlersFrom<ToolExtensionKit.Tools<Produce, Deps>>;

type HandlersBuilder<Produce extends ToolExtensionKit.Any, Deps extends Dependencies, EX, RX> = (
  toolkit: Toolkit.Toolkit<ToolExtensionKit.Tools<Produce, Deps>>,
) => ToolHandlers<Produce, Deps> | Effect.Effect<ToolHandlers<Produce, Deps>, EX, RX>;

export const ToolkitPluginTypeId = "~trajs/harness/ToolkitPlugin";

export class ToolkitPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
  Deps extends Dependencies,
  EX = never,
  RX = never,
> extends Effectable.Class<Toolkit.WithHandler<ToolExtensionKit.Tools<Produce, Deps>>, EX, RX> {
  readonly [ToolkitPluginTypeId]: typeof ToolkitPluginTypeId = ToolkitPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly dependencies: Deps;
  readonly toolkit: Toolkit.Toolkit<ToolExtensionKit.Tools<Produce, Deps>>;
  readonly handlers: HandlersBuilder<Produce, Deps, EX, RX>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly dependencies: Deps;
    readonly toolkit: Toolkit.Toolkit<ToolExtensionKit.Tools<Produce, Deps>>;
    readonly handlers: HandlersBuilder<Produce, Deps, EX, RX>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.dependencies = options.dependencies;
    this.toolkit = options.toolkit;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Toolkit.WithHandler<ToolExtensionKit.Tools<Produce, Deps>>, EX, RX> {
    return this.toolkit
      .toHandlers(this.handlers(this.toolkit))
      .pipe(Effect.flatMap((handlers) => this.toolkit.pipe(Effect.provideContext(handlers))));
  }
}

export type Any = ToolkitPlugin<string, string, ToolExtensionKit.Any, any, any, any>;

export const make =
  <const Pkg extends string, const Id extends string, const Deps extends Dependencies>(
    packageName: Pkg,
    id: Id,
    dependencies: Deps,
  ) =>
  <Produce extends ToolExtensionKit.Any, EX = never, RX = never>(
    produce: Produce,
    handlers: HandlersBuilder<Produce, Deps, EX, RX>,
  ): ToolkitPlugin<Pkg, Id, Produce, Deps, EX, RX> =>
    new ToolkitPlugin({
      packageName,
      id,
      produce,
      dependencies,
      toolkit: ToolExtensionKit.toToolkit(produce, dependencies),
      handlers,
    });
