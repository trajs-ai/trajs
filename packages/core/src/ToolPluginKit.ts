import { Effect, Effectable } from "effect";
import { AiError } from "effect/ai";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import * as Toolkit from "#/Toolkit.ts";
import type * as ToolPlugin from "#/ToolPlugin.ts";

type PluginTools<Plugin extends ToolPlugin.Any> =
  Plugin extends ToolPlugin.ToolPlugin<
    infer Pkg,
    infer Id,
    infer Produce extends ToolExtensionKit.Any,
    infer Deps extends Dependencies
  >
    ? ToolPlugin.ToolsOf<Pkg, Id, Produce, Deps>
    : never;

type ToolsOf<Plugins extends ToolPlugin.Any> = Toolkit.MergeRecords<PluginTools<Plugins>>;

export type WithHandlerOf<Plugins extends ToolPlugin.Any> = Toolkit.WithHandler<ToolsOf<Plugins>>;

export type RequirementsOf<Plugins extends ToolPlugin.Any> = ToolPlugin.RequirementOf<Plugins>;

export type DependenciesOf<Plugins extends ToolPlugin.Any> = DependencyServices<
  Plugins["dependencies"]
>;

export type Any = ToolPluginKit<ToolPlugin.Any>;

type MergedProduce<Plugins extends ToolPlugin.Any> = ToolExtensionKit.Merged<
  readonly [ToolPlugin.ProduceOf<Plugins>]
>;

export class ToolPluginKit<Plugins extends ToolPlugin.Any> extends Effectable.Class<
  WithHandlerOf<Plugins>,
  PluginError,
  ToolPlugin.RequirementOf<Plugins>
> {
  readonly produce: MergedProduce<Plugins>;
  readonly plugins: ReadonlyArray<Plugins>;
  readonly toolkit: Toolkit.Toolkit<ToolsOf<Plugins>>;

  constructor(plugins: ReadonlyArray<Plugins> = []) {
    super();

    // SAFETY: merging the registered plugins' kits yields their merged extensions.
    this.produce = ToolExtensionKit.merge(
      ...plugins.map((plugin) => plugin.produce),
    ) as MergedProduce<Plugins>;
    this.plugins = plugins;
    // SAFETY: tool names are plugin-prefixed, so merging the plugin toolkits yields `ToolsOf`.
    this.toolkit = Toolkit.merge(...plugins.map((plugin) => plugin.toolkit)) as Toolkit.Toolkit<
      ToolsOf<Plugins>
    >;
  }

  asEffect(): Effect.Effect<
    WithHandlerOf<Plugins>,
    PluginError,
    ToolPlugin.RequirementOf<Plugins>
  > {
    const { plugins, toolkit } = this;

    return Effect.gen(function* () {
      const handled = yield* Effect.forEach(plugins, (plugin) => plugin.asEffect());

      const findOwner = (name: string) => {
        for (let index = plugins.length - 1; index >= 0; index -= 1) {
          if (Object.hasOwn(plugins[index].toolkit.tools, name)) return handled[index];
        }

        return undefined;
      };

      // SAFETY: each tool name is unique across the merged toolkit and belongs to exactly one plugin.
      return {
        tools: toolkit.tools,
        handle: (name, params, toolCallId, options) => {
          const owner = findOwner(name);

          if (owner === undefined) {
            // SAFETY: `name` is a `keyof ToolsOf<Plugins>` at the type level, so this is unreachable.
            return Effect.fail(
              AiError.make({
                module: "ToolPluginKit",
                method: `${name}.handle`,
                reason: new AiError.ToolNotFoundError({
                  toolName: name,
                  availableTools: Object.keys(toolkit.tools),
                }),
              }),
            ) as any;
          }

          // SAFETY: the owning plugin's handled toolkit contains every tool under `name`.
          return owner.handle(name as never, params, toolCallId, options) as any;
        },
      } as WithHandlerOf<Plugins>;
    });
  }
}

export const make = <const Plugins extends ReadonlyArray<ToolPlugin.Any>>(
  ...plugins: Plugins
): ToolPluginKit<Plugins[number]> =>
  // SAFETY: `Plugins` is the tuple of registered plugins, so its element union is `Plugins[number]`.
  new ToolPluginKit<Plugins[number]>(plugins);

export const empty: ToolPluginKit<never> = make();

type Merged<Kits extends ReadonlyArray<Any>> =
  Kits[number] extends ToolPluginKit<infer Plugins> ? Plugins : never;

export const merge = <const Kits extends ReadonlyArray<Any>>(
  ...kits: Kits
): ToolPluginKit<Merged<Kits>> =>
  // SAFETY: flattening the kits preserves the union of their plugins, matching `Merged`.
  new ToolPluginKit<Merged<Kits>>(kits.flatMap((kit) => kit.plugins) as any);
