import { Tool, type Toolkit } from "@trajs/core";
import { Effect } from "effect";
import * as AiError from "effect/ai/AiError";

type Toolkits = Readonly<Record<string, Toolkit.WithHandler<any>>>;

type NativeTools<Kits extends Toolkits> = string extends keyof Kits
  ? any
  : Toolkit.SimplifyRecord<
      Toolkit.MergeRecords<
        {
          [Prefix in keyof Kits & string]: {
            [Name in keyof Kits[Prefix]["tools"] & string as `${Prefix}_${Name}`]: Omit<
              Kits[Prefix]["tools"][Name],
              "name"
            > & {
              readonly name: `${Prefix}_${Name}`;
            };
          };
        }[keyof Kits & string]
      >
    >;

export interface ToolRegistry<Kits extends Toolkits = Toolkits> extends Effect.Effect<
  Toolkit.WithHandler<NativeTools<Kits>>
> {
  readonly toolkits: Readonly<Kits>;
}

export const make = <const Kits extends Toolkits>(kits: Kits): ToolRegistry<Kits> => {
  const toolkits = { ...kits };

  return Object.assign(native(toolkits), { toolkits });
};

const native = <Kits extends Toolkits>(
  toolkits: Kits,
): Effect.Effect<Toolkit.WithHandler<NativeTools<Kits>>> =>
  Effect.sync(() => {
    type Tools = Kits[keyof Kits]["tools"];

    const tools: Record<string, Tool.Any> = {};
    const routes = new Map<string, { toolkit: Toolkit.WithHandler<Tools>; name: string }>();

    for (const [prefix, toolkit] of Object.entries(toolkits)) {
      for (const [name, tool] of Object.entries<Tool.Any>(toolkit.tools)) {
        const exposedName = `${prefix}_${name}`;

        if (routes.has(exposedName)) {
          throw new Error(`Duplicate tool name: ${exposedName}`);
        }

        if (Tool.isProviderDefined(tool)) {
          throw new Error(`Cannot prefix provider-defined tool: ${exposedName}`);
        }

        const renamed = Object.create(Object.getPrototypeOf(tool));

        Object.assign(renamed, tool, { name: exposedName });
        Object.defineProperty(tools, exposedName, { value: renamed, enumerable: true });
        routes.set(exposedName, { toolkit, name });
      }
    }

    // SAFETY: each exposed name maps to the original tool with only its name changed.
    return {
      tools,
      handle: (name: string, params, toolCallId, options) => {
        const route = routes.get(name);

        if (route === undefined) {
          return Effect.fail(
            AiError.make({
              module: "ToolRegistry",
              method: `${name}.handle`,
              reason: new AiError.ToolNotFoundError({
                toolName: name,
                availableTools: Object.keys(tools),
              }),
            }),
          );
        }

        return route.toolkit.handle(route.name, params, toolCallId, options);
      },
    } as Toolkit.WithHandler<NativeTools<Kits>>;
  });
