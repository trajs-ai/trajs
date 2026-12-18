import { Tool, type Toolkit } from "@trajs/core";
import { Chunk, Effect, Option, Predicate, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";
import * as McpClient from "effect/ai/McpClient";
import { dual } from "effect/Function";

import { PluginFailed } from "#/PluginError.ts";
import type * as ToolPlugin from "#/ToolPlugin.ts";

type Toolkits = Readonly<Record<string, Toolkit.WithHandler<any>>>;

type Tools = Record<string, Tool.Any>;

type DynamicTool = Tool.Tool<
  string,
  {
    readonly parameters: Schema.Codec<unknown, unknown>;
    readonly success: Schema.Codec<unknown, unknown>;
    readonly failure: Schema.Codec<unknown, unknown>;
    readonly failureMode: Tool.FailureMode;
  }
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

type NativeTools<Kits extends Toolkits> = Toolkit.SimplifyRecord<
  Toolkit.MergeRecords<
    {
      [Prefix in keyof Kits & string]: Prefixed<Prefix, Kits[Prefix]["tools"]>;
    }[keyof Kits & string]
  >
>;

type Registration<E, R> = Readonly<{
  prefix: string | null;
  toolkit: Effect.Effect<Toolkit.WithHandler<any>, E, R>;
}>;

const Registrations = Symbol("~trajs/harness/ToolRegistry");

const isExecutionFailure = Schema.is(Tool.ExecutionFailure);

const executionFailureError = (toolName: string, reason: string) =>
  AiError.make({
    module: "ToolRegistry",
    method: `${toolName}.call`,
    reason: new AiError.UnknownError({ description: `Tool execution failed: ${reason}` }),
  });

export interface ToolRegistry<
  Kits extends Toolkits = Toolkits,
  T extends Tools = string extends keyof Kits ? Record<string, DynamicTool> : NativeTools<Kits>,
  E = PluginFailed,
  R = never,
> extends Effect.Effect<RegisteredTools<T>, E, R> {
  readonly toolkits: Readonly<Kits>;
  readonly [Registrations]: Chunk.Chunk<Registration<E, R>>;
}

const withCall = <T extends Tools>(toolkit: Toolkit.WithHandler<T>): RegisteredTools<T> => {
  return {
    ...toolkit,
    call: (name, params, toolCallId) =>
      Effect.gen(function* () {
        if (!Object.hasOwn(toolkit.tools, name)) {
          return yield* AiError.make({
            module: "ToolRegistry",
            method: `${name}.call`,
            reason: new AiError.ToolNotFoundError({
              toolName: name,
              availableTools: Object.keys(toolkit.tools),
            }),
          });
        }

        const codec = Schema.toCodecJson<T[typeof name]["parametersSchema"]>(
          toolkit.tools[name].parametersSchema,
        );

        const encoded = yield* Schema.encodeEffect(codec)(params).pipe(
          Effect.mapError(({ message }) =>
            AiError.make({
              module: "ToolRegistry",
              method: `${name}.call`,
              reason: new AiError.ToolParameterValidationError({
                toolName: name,
                description: message,
              }),
            }),
          ),
        );

        const output = yield* toolkit
          .handle(name, encoded, toolCallId)
          .pipe(Effect.flatMap(Stream.runLast));

        if (Option.isNone(output)) {
          return yield* Effect.die(new Error(`Tool "${name}" completed without a result`));
        }

        if (output.value.preliminary) {
          return yield* Effect.die(
            new Error(`Tool "${name}" completed with only preliminary results`),
          );
        }

        // SAFETY: Toolkit results preserve the relation between isFailure and result.
        const result = output.value as
          | { readonly isFailure: true; readonly result: Tool.FailureResult<T[typeof name]> }
          | { readonly isFailure: false; readonly result: Tool.Success<T[typeof name]> };

        if (result.isFailure) {
          if (isExecutionFailure(result.result)) {
            return yield* executionFailureError(name, result.result.reason);
          }

          return yield* Effect.fail(result.result);
        }

        return result.result;
      }),
  };
};

const native = <T extends Tools, E, R>(
  registrations: Chunk.Chunk<Registration<E, R>>,
): Effect.Effect<Toolkit.WithHandler<T>, E, R> =>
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
    const toolkit = {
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

    return toolkit;
  });

const makeRegistry = <Kits extends Toolkits, T extends Tools, E, R = never>(
  toolkits: Kits,
  registrations: Chunk.Chunk<Registration<E, R>>,
): ToolRegistry<Kits, T, E, R> =>
  Object.assign(native<T, E, R>(registrations).pipe(Effect.map(withCall)), {
    toolkits,
    [Registrations]: registrations,
  });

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

export const transform = <
  Kits extends Toolkits,
  From extends Tools,
  E,
  R,
  To extends Tools,
  E1 = never,
  R1 = never,
>(
  registry: ToolRegistry<Kits, From, E, R>,
  to: Toolkit.Toolkit<To>,
  build: (
    source: RegisteredTools<From>,
  ) => Toolkit.HandlersFrom<To> | Effect.Effect<Toolkit.HandlersFrom<To>, E1, R1>,
): ToolRegistry<{}, To, E | E1, R | R1> => {
  const toolkit = registry.pipe(
    Effect.flatMap((source) => to.toHandlers(build(source))),
    Effect.flatMap((handlers) => to.pipe(Effect.provideContext(handlers))),
  );

  return makeRegistry({}, Chunk.of({ prefix: null, toolkit }));
};

type AnyRegistry = ToolRegistry<Toolkits, Tools, unknown, unknown>;

type Prefix = string | null | undefined;

type Options<P extends Prefix = Prefix> = { readonly prefix?: P };

type Registered<
  Self extends AnyRegistry,
  Tag extends string,
  P extends Prefix,
  T extends Tools,
  E = never,
> = ToolRegistry<
  Self["toolkits"],
  Effect.Success<Self>["tools"] & Prefixed<P extends undefined ? Tag : P, T>,
  Effect.Error<Self> | E,
  Effect.Services<Self>
>;

const isDataFirst = (args: IArguments) => Predicate.hasProperty(args[0], Registrations);

type AnyPlugin = ToolPlugin.ToolPlugin<string, string, any>;

export const registerPlugin: {
  <Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    plugin: Plugin,
    options?: Options<P>,
  ): <Self extends AnyRegistry>(
    self: Self,
  ) => Registered<Self, Plugin["tag"], P, Effect.Success<Plugin>["tools"]>;
  <Self extends AnyRegistry, Plugin extends AnyPlugin, const P extends Prefix = undefined>(
    self: Self,
    plugin: Plugin,
    options?: Options<P>,
  ): Registered<Self, Plugin["tag"], P, Effect.Success<Plugin>["tools"]>;
} = dual(
  isDataFirst,
  (self: AnyRegistry, plugin: AnyPlugin, { prefix = plugin.tag }: Options = {}) =>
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
  ): <Self extends AnyRegistry>(self: Self) => Registered<Self, Tag, P, RemoteTools, PluginFailed>;
  <Self extends AnyRegistry, Tag extends string, const P extends Prefix = undefined>(
    self: Self,
    tag: Tag,
    client: McpClient.McpClient,
    options?: Options<P>,
  ): Registered<Self, Tag, P, RemoteTools, PluginFailed>;
} = dual(
  isDataFirst,
  (self: AnyRegistry, tag: string, client: McpClient.McpClient, { prefix = tag }: Options = {}) => {
    const toolkit = McpClient.toolkit(client).pipe(
      Effect.mapError((cause) => new PluginFailed({ cause })),
    );

    return makeRegistry(self.toolkits, self[Registrations].pipe(Chunk.append({ prefix, toolkit })));
  },
);
