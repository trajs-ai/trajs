import { type Tool, ToolExtensionKit, type Toolkit } from "@trajs/core";
import { type Context, Effect, Effectable } from "effect";

export const ToolPluginTypeId = "~trajs/harness/ToolPlugin";

export class ToolPlugin<
  Pkg extends string,
  Id extends string,
  Kit extends ToolExtensionKit.Any,
> extends Effectable.Class<Toolkit.WithHandler<ToolExtensionKit.Tools<Kit>>> {
  readonly [ToolPluginTypeId]: typeof ToolPluginTypeId = ToolPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly kit: Kit;
  readonly handlers: Context.Context<Tool.HandlersFor<ToolExtensionKit.Tools<Kit>>>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly kit: Kit;
    readonly handlers: Context.Context<Tool.HandlersFor<ToolExtensionKit.Tools<Kit>>>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.kit = options.kit;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Toolkit.WithHandler<ToolExtensionKit.Tools<Kit>>> {
    return ToolExtensionKit.toToolkit(this.kit).pipe(Effect.provideContext(this.handlers));
  }
}

export type Any = ToolPlugin<string, string, ToolExtensionKit.Any>;

export const make =
  <const Pkg extends string, const Id extends string>(packageName: Pkg, id: Id) =>
  <Kit extends ToolExtensionKit.Any>(
    kit: Kit,
  ): Effect.Effect<
    ToolPlugin<Pkg, Id, Kit>,
    never,
    Tool.HandlersFor<ToolExtensionKit.Tools<Kit>>
  > =>
    Effect.gen(function* () {
      const handlers = yield* Effect.context<Tool.HandlersFor<ToolExtensionKit.Tools<Kit>>>();

      return new ToolPlugin({
        packageName,
        id,
        kit,
        handlers,
      });
    });
