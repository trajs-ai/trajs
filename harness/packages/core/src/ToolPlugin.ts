import { type Tool, ToolExtensionKit, type Toolkit } from "@trajs/core";
import { type Context, Effect, Effectable } from "effect";

export const ToolPluginTypeId = "~trajs/harness/ToolPlugin";

export class ToolPlugin<
  Pkg extends string,
  Id extends string,
  Produce extends ToolExtensionKit.Any,
> extends Effectable.Class<Toolkit.WithHandler<ToolExtensionKit.Tools<Produce>>> {
  readonly [ToolPluginTypeId]: typeof ToolPluginTypeId = ToolPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly produce: Produce;
  readonly handlers: Context.Context<Tool.HandlersFor<ToolExtensionKit.Tools<Produce>>>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly produce: Produce;
    readonly handlers: Context.Context<Tool.HandlersFor<ToolExtensionKit.Tools<Produce>>>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.produce = options.produce;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Toolkit.WithHandler<ToolExtensionKit.Tools<Produce>>> {
    return ToolExtensionKit.toToolkit(this.produce).pipe(Effect.provideContext(this.handlers));
  }
}

export type Any = ToolPlugin<string, string, ToolExtensionKit.Any>;

export const make =
  <const Pkg extends string, const Id extends string>(packageName: Pkg, id: Id) =>
  <Produce extends ToolExtensionKit.Any>(
    produce: Produce,
  ): Effect.Effect<
    ToolPlugin<Pkg, Id, Produce>,
    never,
    Tool.HandlersFor<ToolExtensionKit.Tools<Produce>>
  > =>
    Effect.gen(function* () {
      const handlers = yield* Effect.context<Tool.HandlersFor<ToolExtensionKit.Tools<Produce>>>();

      return new ToolPlugin({
        packageName,
        id,
        produce,
        handlers,
      });
    });
