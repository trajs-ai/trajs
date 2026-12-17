import { Tool, type Toolkit } from "@trajs/core";
import { Chunk, Effect, Predicate } from "effect";
import * as AiError from "effect/ai/AiError";
import * as McpClient from "effect/ai/McpClient";
import { dual } from "effect/Function";

import { PluginFailed } from "#/PluginError.ts";
import type * as ToolPlugin from "#/ToolPlugin.ts";

type Toolkits = Readonly<Record<string, Toolkit.WithHandler<any>>>;

type Tools = Record<string, Tool.Any>;

type Renamed<T, Name extends string> =
  T extends Tool.Tool<string, infer Config, infer R, infer Mode>
    ? Tool.Tool<Name, Config, R, Mode> & Omit<T, keyof Tool.Any>
    : never;

type Prefixed<Prefix extends string | null, T extends Tools> = Prefix extends string
  ? {
      readonly [Name in keyof T & string as `${Prefix}_${Name}`]: Renamed<
        T[Name],
        `${Prefix}_${Name}`
      >;
    }
  : T;

type NativeTools<Kits extends Toolkits> = string extends keyof Kits
  ? any
  : Toolkit.SimplifyRecord<
      Toolkit.MergeRecords<
        {
          [Prefix in keyof Kits & string]: Prefixed<Prefix, Kits[Prefix]["tools"]>;
        }[keyof Kits & string]
      >
    >;

type Registration<E> = Readonly<{
  prefix: string | null;
  toolkit: Effect.Effect<Toolkit.WithHandler<any>, E>;
}>;

const Registrations = Symbol("~trajs/harness/ToolRegistry");

export interface ToolRegistry<
  Kits extends Toolkits = Toolkits,
  T extends Tools = NativeTools<Kits>,
  E = PluginFailed,
> extends Effect.Effect<Toolkit.WithHandler<T>, E> {
  readonly toolkits: Readonly<Kits>;
  readonly [Registrations]: Chunk.Chunk<Registration<E>>;
}

const native = <T extends Tools, E>(
  registrations: Chunk.Chunk<Registration<E>>,
): Effect.Effect<Toolkit.WithHandler<T>, E> =>
  Effect.gen(function* () {
    type Source = Toolkit.WithHandler<Record<string, T[keyof T]>>;

    const tools: Tools = {};
    const routes = new Map<string, { toolkit: Source; name: string }>();

    for (const { prefix, toolkit: source } of registrations) {
      const toolkit = yield* source;

      for (const [name, tool] of Object.entries<Tool.Any>(toolkit.tools)) {
        const exposedName = prefix === null ? name : `${prefix}_${name}`;

        if (routes.has(exposedName)) {
          throw new Error(`Duplicate tool name: ${exposedName}`);
        }

        if (prefix !== null && Tool.isProviderDefined(tool)) {
          throw new Error(`Cannot prefix provider-defined tool: ${exposedName}`);
        }

        let exposed = tool;

        if (prefix !== null) {
          exposed = Object.create(Object.getPrototypeOf(tool));
          Object.assign(exposed, tool, { name: exposedName });
        }

        Object.defineProperty(tools, exposedName, { value: exposed, enumerable: true });
        routes.set(exposedName, { toolkit, name });
      }
    }

    // SAFETY: each exposed name maps to the original tool and its handler.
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
    } as Toolkit.WithHandler<T>;
  });

const makeRegistry = <Kits extends Toolkits, T extends Tools, E>(
  toolkits: Kits,
  registrations: Chunk.Chunk<Registration<E>>,
): ToolRegistry<Kits, T, E> =>
  Object.assign(native<T, E>(registrations), { toolkits, [Registrations]: registrations });

export function make(): ToolRegistry<{}, {}, never>;
export function make<const Kits extends Toolkits>(
  kits: Kits,
): ToolRegistry<Kits, NativeTools<Kits>, never>;
export function make(kits: Toolkits = {}) {
  const toolkits = { ...kits };

  const registrations = Object.entries(toolkits).map(([prefix, toolkit]) => ({
    prefix,
    toolkit: Effect.succeed(toolkit),
  }));

  return makeRegistry(toolkits, Chunk.fromIterable(registrations));
}

type Prefix = string | null | undefined;

type Options<P extends Prefix = Prefix> = { readonly prefix?: P };

type Registered<
  Self extends ToolRegistry,
  Tag extends string,
  P extends Prefix,
  T extends Tools,
  E = never,
> = ToolRegistry<
  Self["toolkits"],
  Effect.Success<Self>["tools"] & Prefixed<P extends undefined ? Tag : P, T>,
  Effect.Error<Self> | E
>;

const isDataFirst = (args: IArguments) => Predicate.hasProperty(args[0], Registrations);

type AnyPlugin = ToolPlugin.ToolPlugin<string, string, any>;

export const registerPlugin: {
  <Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    plugin: Plugin,
    options?: Options<P>,
  ): <Self extends ToolRegistry>(
    self: Self,
  ) => Registered<Self, Plugin["tag"], P, Effect.Success<Plugin>["tools"]>;
  <Self extends ToolRegistry, Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    self: Self,
    plugin: Plugin,
    options?: Options<P>,
  ): Registered<Self, Plugin["tag"], P, Effect.Success<Plugin>["tools"]>;
} = dual(
  isDataFirst,
  (self: ToolRegistry, plugin: AnyPlugin, { prefix = plugin.tag }: Options = {}) =>
    makeRegistry(
      self.toolkits,
      self[Registrations].pipe(Chunk.append({ prefix, toolkit: plugin })),
    ),
);

// @effect-diagnostics experimentalApiUsage:off
type RemoteTools = Record<string, McpClient.RemoteTool>;

export const registerMcpClient: {
  <Tag extends string, const P extends Prefix = undefined>(
    tag: Tag,
    client: McpClient.McpClient,
    options?: Options<P>,
  ): <Self extends ToolRegistry>(self: Self) => Registered<Self, Tag, P, RemoteTools, PluginFailed>;
  <Self extends ToolRegistry, Tag extends string, const P extends Prefix = undefined>(
    self: Self,
    tag: Tag,
    client: McpClient.McpClient,
    options?: Options<P>,
  ): Registered<Self, Tag, P, RemoteTools, PluginFailed>;
} = dual(
  isDataFirst,
  (
    self: ToolRegistry,
    tag: string,
    client: McpClient.McpClient,
    { prefix = tag }: Options = {},
  ) => {
    const toolkit = McpClient.toolkit(client).pipe(
      Effect.mapError((cause) => new PluginFailed({ cause })),
    );

    return makeRegistry(self.toolkits, self[Registrations].pipe(Chunk.append({ prefix, toolkit })));
  },
);
