import { Tool, type ToolExtensionKit, type Toolkit } from "@trajs/core";
import { Chunk, Effect, Option, Predicate, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";
import * as McpClient from "effect/ai/McpClient";
import { dual } from "effect/Function";

import { PluginFailed } from "#/PluginError.ts";
import type * as ToolPlugin from "#/ToolPlugin.ts";

type Toolkits = Readonly<Record<string, Toolkit.WithHandler<any>>>;

type Tools = Record<string, Tool.Any>;

type Prefix = string | null | undefined;

type DynamicTool = Tool.Tool<
  string,
  {
    readonly parameters: Schema.Codec<unknown>;
    readonly success: Schema.Codec<unknown>;
    readonly failure: Schema.Codec<unknown>;
    readonly failureMode: Tool.FailureMode;
  }
>;

type Renamed<T, Name extends string> =
  T extends Tool.Tool<string, infer Config, infer R, infer Mode>
    ? Tool.Tool<Name, Config, R, Mode> & Omit<T, keyof Tool.Any>
    : never;

type Prefixed<P extends Prefix, T extends Tools> = P extends string
  ? { readonly [K in keyof T & string as `${P}_${K}`]: Renamed<T[K], `${P}_${K}`> }
  : T;

type NativeTools<Kits extends Toolkits> = Toolkit.MergeRecords<
  { [P in keyof Kits & string]: Prefixed<P, Kits[P]["tools"]> }[keyof Kits & string]
>;

interface RegisteredTools<T extends Tools> extends Toolkit.WithHandler<T> {
  readonly call: <Name extends keyof T & string>(
    name: Name,
    params: Tool.Parameters<T[Name]>,
    toolCallId?: string,
  ) => Effect.Effect<
    Tool.Success<T[Name]>,
    Tool.Failure<T[Name]> | AiError.AiError,
    Tool.HandlerServices<T[Name]> | T[Name]["parametersSchema"]["EncodingServices"]
  >;
}

const Registrations = Symbol("~trajs/harness/ToolRegistry");

type Registration<E, R> = readonly [
  prefix: string | null,
  toolkit: Effect.Effect<Toolkit.WithHandler<any>, E, R>,
];

export interface ToolRegistry<
  Kits extends Toolkits = Toolkits,
  T extends Tools = string extends keyof Kits ? Record<string, DynamicTool> : NativeTools<Kits>,
  E = PluginFailed,
  R = never,
  Kit extends ToolExtensionKit.Any = ToolExtensionKit.Any,
> extends Effect.Effect<RegisteredTools<T>, E, R> {
  readonly toolkits: Readonly<Kits>;
  readonly extensionKits: Chunk.Chunk<Kit>;
  readonly [Registrations]: Chunk.Chunk<Registration<E, R>>;
}

const isExecutionFailure = Schema.is(Tool.ExecutionFailure);

const error = (method: string, reason: AiError.AiErrorReason) =>
  AiError.make({ module: "ToolRegistry", method, reason });

const notFound = (tools: Tools, name: string, method: "handle" | "call") =>
  error(
    `${name}.${method}`,
    new AiError.ToolNotFoundError({ toolName: name, availableTools: Object.keys(tools) }),
  );

const makeCall = <T extends Tools>(toolkit: Toolkit.WithHandler<T>): RegisteredTools<T>["call"] =>
  Effect.fnUntraced(function* (name, params, toolCallId) {
    const { tools, handle } = toolkit;

    if (!Object.hasOwn(tools, name)) return yield* notFound(tools, name, "call");

    const codec = Schema.toCodecJson<T[typeof name]["parametersSchema"]>(
      tools[name].parametersSchema,
    );

    const encoded = yield* Schema.encodeEffect(codec)(params).pipe(
      Effect.mapError(({ message }) =>
        error(
          `${name}.call`,
          new AiError.ToolParameterValidationError({ toolName: name, description: message }),
        ),
      ),
    );

    const output = yield* handle(name, encoded, toolCallId).pipe(Effect.flatMap(Stream.runLast));

    if (Option.isNone(output)) {
      return yield* Effect.die(new Error(`Tool "${name}" completed without a result`));
    }

    if (output.value.preliminary) {
      return yield* Effect.die(new Error(`Tool "${name}" completed with only preliminary results`));
    }

    // SAFETY: Toolkit sets isFailure according to the result it emits.
    const { isFailure, result } = output.value as
      | { isFailure: true; result: Tool.FailureResult<T[typeof name]> }
      | { isFailure: false; result: Tool.Success<T[typeof name]> };

    if (!isFailure) return result;

    if (isExecutionFailure(result)) {
      return yield* error(
        `${name}.call`,
        new AiError.UnknownError({ description: `Tool execution failed: ${result.reason}` }),
      );
    }

    return yield* Effect.fail(result);
  });

const rename = (tool: Tool.Any, name: string): Tool.Any => {
  if (Tool.isProviderDefined(tool)) throw new Error(`Cannot prefix provider-defined tool: ${name}`);

  const copy = Object.create(Object.getPrototypeOf(tool));

  return Object.assign(copy, tool, { name });
};

const makeRegistry = <
  Kits extends Toolkits,
  T extends Tools,
  E = never,
  R = never,
  Kit extends ToolExtensionKit.Any = never,
>(
  toolkits: Kits,
  registrations: Chunk.Chunk<Registration<E, R>> = Chunk.empty(),
  extensionKits: Chunk.Chunk<Kit> = Chunk.empty(),
): ToolRegistry<Kits, T, E, R, Kit> => {
  const registry = Effect.gen(function* () {
    type Source = Toolkit.WithHandler<Record<string, T[keyof T]>>;

    const tools: Tools = {};
    const routes = new Map<string, { toolkit: Source; name: string }>();

    const add = (prefix: string | null, toolkit: Source) => {
      for (const [name, tool] of Object.entries(toolkit.tools)) {
        const exposed = prefix === null ? name : `${prefix}_${name}`;

        if (routes.has(exposed)) throw new Error(`Duplicate tool name: ${exposed}`);

        Object.defineProperty(tools, exposed, {
          value: prefix === null ? tool : rename(tool, exposed),
          enumerable: true,
        });
        routes.set(exposed, { toolkit, name });
      }
    };

    for (const [prefix, toolkit] of Object.entries(toolkits)) add(prefix, toolkit);

    for (const [prefix, toolkit] of registrations) add(prefix, yield* toolkit);

    // SAFETY: each exposed name maps to the original tool and its handler.
    const toolkit = {
      tools,
      handle: (name: string, ...args) => {
        const route = routes.get(name);

        return route === undefined
          ? Effect.fail(notFound(tools, name, "handle"))
          : route.toolkit.handle(route.name, ...args);
      },
    } as Toolkit.WithHandler<T>;

    return { ...toolkit, call: makeCall(toolkit) };
  });

  return Object.assign(registry, { toolkits, extensionKits, [Registrations]: registrations });
};

export function make(): ToolRegistry<{}, {}, never, never, never>;
export function make<const Kits extends Toolkits>(
  kits: Kits,
): ToolRegistry<Kits, NativeTools<Kits>, never, never, never>;
export function make(kits: Toolkits = {}) {
  return makeRegistry({ ...kits });
}

export const empty: ToolRegistry<{}, {}, never, never, never> = make();

export const transform = <
  Kits extends Toolkits,
  From extends Tools,
  E,
  R,
  To extends Tools,
  E1 = never,
  R1 = never,
  Kit extends ToolExtensionKit.Any = never,
>(
  registry: ToolRegistry<Kits, From, E, R, Kit>,
  to: Toolkit.Toolkit<To>,
  build: (
    source: RegisteredTools<From>,
  ) => Toolkit.HandlersFrom<To> | Effect.Effect<Toolkit.HandlersFrom<To>, E1, R1>,
): ToolRegistry<{}, To, E | E1, R | R1, Kit> => {
  const toolkit = Effect.gen(function* () {
    const source = yield* registry;
    const handlers = yield* to.toHandlers(build(source));

    return yield* to.pipe(Effect.provideContext(handlers));
  });

  return makeRegistry({}, Chunk.of([null, toolkit]), registry.extensionKits);
};

type AnyRegistry = ToolRegistry<Toolkits, Tools, unknown, unknown>;

type AnyPlugin = ToolPlugin.ToolPlugin<string, string, any>;

type Options<P extends Prefix = Prefix> = { readonly prefix?: P };

type Registered<
  Self extends AnyRegistry,
  Tag extends string,
  P extends Prefix,
  T extends Tools,
  E = never,
  Kit extends ToolExtensionKit.Any = never,
> = ToolRegistry<
  Self["toolkits"],
  Effect.Success<Self>["tools"] & Prefixed<P extends undefined ? Tag : P, T>,
  Effect.Error<Self> | E,
  Effect.Services<Self>,
  Chunk.Chunk.Infer<Self["extensionKits"]> | Kit
>;

const isDataFirst = (args: IArguments) => Predicate.hasProperty(args[0], Registrations);

const register = <E, R>(
  self: AnyRegistry,
  registration: Registration<E, R>,
  kit?: ToolExtensionKit.Any,
) =>
  makeRegistry(
    self.toolkits,
    self[Registrations].pipe(Chunk.append(registration)),
    kit === undefined ? self.extensionKits : self.extensionKits.pipe(Chunk.append(kit)),
  );

type RegisteredPlugin<
  Self extends AnyRegistry,
  Plugin extends AnyPlugin,
  P extends Prefix,
> = Registered<
  Self,
  Plugin["tag"],
  P,
  Effect.Success<Plugin>["tools"],
  never,
  // Keep a choice of plugins in one kit so its alternatives are not all treated as registered.
  Pick<Plugin["kit"], keyof ToolExtensionKit.Any>
>;

export const registerPlugin: {
  <Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    plugin: Plugin,
    options?: Options<P>,
  ): <Self extends AnyRegistry>(self: Self) => RegisteredPlugin<Self, Plugin, P>;
  <Self extends AnyRegistry, Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    self: Self,
    plugin: Plugin,
    options?: Options<P>,
  ): RegisteredPlugin<Self, Plugin, P>;
} = dual(
  isDataFirst,
  (self: AnyRegistry, plugin: AnyPlugin, { prefix = plugin.tag }: Options = {}) =>
    register(self, [prefix, plugin], plugin.kit),
);

// @effect-diagnostics experimentalApiUsage:off
type RemoteTools = Record<string, McpClient.RemoteTool>;

export const registerMcpClient: {
  <Tag extends string, const P extends Prefix = undefined>(
    tag: Tag,
    client: McpClient.McpClient,
    options?: Options<P>,
  ): <Self extends AnyRegistry>(self: Self) => Registered<Self, Tag, P, RemoteTools, PluginFailed>;
  <Self extends AnyRegistry, Tag extends string, const P extends Prefix = undefined>(
    self: Self,
    tag: Tag,
    client: McpClient.McpClient,
    options?: Options<P>,
  ): Registered<Self, Tag, P, RemoteTools, PluginFailed>;
} = dual(
  isDataFirst,
  (self: AnyRegistry, tag: string, client: McpClient.McpClient, { prefix = tag }: Options = {}) =>
    register(self, [
      prefix,
      McpClient.toolkit(client).pipe(Effect.mapError((cause) => new PluginFailed({ cause }))),
    ]),
);
