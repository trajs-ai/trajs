import { type Tool, type ToolExtensionKit, type Toolkit } from "@trajs/core";
import { Context, Effect, Effectable, Layer, Option, Predicate, Schema, Stream } from "effect";
import type { AiError } from "effect/ai";
import { dual } from "effect/Function";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";
import * as ToolPlugin from "#/ToolPlugin.ts";

export const ToolRuntimeTypeId = "~trajs/harness/ToolRuntime";

type Tools = Record<string, Tool.Any>;

type AnyPlugin = ToolPlugin.ToolPlugin<any, any, any, any>;

type ToolsOfPlugin<Plugin extends AnyPlugin> = Plugin extends {
  readonly toolkit: Toolkit.Toolkit<infer Tools>;
}
  ? Tools
  : never;

type HandlersOfPlugin<Plugin extends AnyPlugin> = Toolkit.HandlersFrom<ToolsOfPlugin<Plugin>>;

type PluginHandlerOf<Plugin extends AnyPlugin> =
  Plugin extends ToolPlugin.ToolPlugin<
    infer Pkg,
    infer Id,
    infer Produce extends ToolExtensionKit.Any,
    any
  >
    ? ToolPlugin.Handler<Pkg, Id, Produce>
    : never;

type SourceServices<T extends Tools> =
  | Tool.HandlersFor<T>
  | Tool.HandlerServices<T[keyof T & string]>;

type InvokeError<T extends Tools> = Tool.FailureResult<T[keyof T & string]> | AiError.AiError;

type RuntimeInput<T extends Tools> = Readonly<{
  tools: Readonly<T>;
  invoke: (
    name: string,
    params: Schema.Json,
    toolCallId?: string,
  ) => Effect.Effect<Schema.Json, InvokeError<T>>;
}>;

const runtimeInput = <T extends Tools>(
  toolkit: Toolkit.Toolkit<T>,
  context: Context.Context<SourceServices<T>>,
): Effect.Effect<RuntimeInput<T>> =>
  Effect.map(toolkit.pipe(Effect.provideContext(context)), (handled) => ({
    tools: toolkit.tools,
    invoke(name, params, toolCallId) {
      // SAFETY: `handle` validates the name at runtime and reports unknown tools as `AiError`.
      const handle = handled.handle(name as keyof T, params, toolCallId) as Effect.Effect<
        Stream.Stream<Tool.HandlerResult<Tool.Any>, InvokeError<T>, SourceServices<T>>,
        InvokeError<T>,
        SourceServices<T>
      >;

      return Effect.flatMap(handle, (stream) =>
        stream.pipe(
          Stream.filter((result) => !result.preliminary),
          Stream.runLast,
        ),
      ).pipe(
        Effect.provideContext(context),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.die(new Error(`Tool "${name}" produced no final result`)),
            // SAFETY: failures surface as `InvokeError` and encoded results are JSON values.
            onSome: (result) =>
              result.isFailure
                ? Effect.fail(result.result as InvokeError<T>)
                : Effect.succeed(result.encodedResult as Schema.Json),
          }),
        ),
      );
    },
  }));

export type RuntimeHandler<Plugin extends AnyPlugin, R = never> = <Source extends Tools>(
  source: RuntimeInput<Source>,
) => HandlersOfPlugin<Plugin> | Effect.Effect<HandlersOfPlugin<Plugin>, PluginError, R>;

type RuntimeHandlerEffect<Plugin extends AnyPlugin, R = never> = Effect.Effect<
  RuntimeHandler<Plugin, R>,
  PluginError,
  R
>;

type OnRuntime<Plugin extends AnyPlugin, R> =
  | RuntimeHandler<Plugin, R>
  | RuntimeHandlerEffect<Plugin, R>;

type RuntimeBuilder<Plugin extends AnyPlugin> = <Source extends Tools>(
  toolkit: Toolkit.Toolkit<Source>,
) => Effect.Effect<Context.Context<PluginHandlerOf<Plugin>>, PluginError, SourceServices<Source>>;

export interface Handler<Pkg extends string, Id extends string, Plugin extends AnyPlugin> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly plugin: Plugin;
}

export class ToolRuntime<
  Pkg extends string,
  Id extends string,
  Plugin extends AnyPlugin,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  RuntimeBuilder<Plugin>,
  PluginError,
  Handler<Pkg, Id, Plugin> | DependencyServices<Deps>
> {
  readonly [ToolRuntimeTypeId]: typeof ToolRuntimeTypeId = ToolRuntimeTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly plugin: Plugin;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Plugin>,
    RuntimeHandlerEffect<Plugin, DependencyServices<Deps>>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly plugin: Plugin;
    readonly dependencies: Deps;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.plugin = options.plugin;
    this.dependencies = options.dependencies;
    this.handler = Context.Service(`${ToolRuntimeTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    RuntimeBuilder<Plugin>,
    PluginError,
    Handler<Pkg, Id, Plugin> | DependencyServices<Deps>
  > {
    const { plugin, handler } = this;

    return Effect.gen(function* () {
      const onRuntime = yield* handler.pipe(Effect.flatten);
      const context = yield* Effect.context<DependencyServices<Deps>>();

      return Effect.fnUntraced(function* <Source extends Tools>(toolkit: Toolkit.Toolkit<Source>) {
        const source = yield* Effect.context<SourceServices<Source>>();
        const input = yield* runtimeInput(toolkit, source);

        const buildHandlers = Effect.gen(function* () {
          const handlers = onRuntime(input);

          const effect = Effect.isEffect(handlers)
            ? handlers.pipe(Effect.provideContext(context))
            : Effect.succeed(handlers);

          return yield* effect;
        });

        const toolHandler: Effect.Effect<
          ToolPlugin.ToolHandler<any, any, any, any>,
          PluginError
        > = Effect.map(buildHandlers, (handlers) => () => Effect.succeed(handlers));

        return yield* plugin.toHandlers(toolHandler);
      });
    });
  }

  toHandlers(
    onRuntime: OnRuntime<Plugin, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Plugin>>> {
    const effect = Effect.isEffect(onRuntime) ? onRuntime : Effect.succeed(onRuntime);

    return Effect.succeed(Context.make(this.handler, effect));
  }

  toLayer(
    onRuntime: OnRuntime<Plugin, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Plugin>> {
    return Layer.effectContext(this.toHandlers(onRuntime));
  }
}

export type Any = ToolRuntime<string, string, AnyPlugin, any>;

export type ExposeOf<Runtime> =
  Runtime extends ToolRuntime<any, any, infer Plugin extends AnyPlugin, any>
    ? ToolsOfPlugin<Plugin>
    : never;

export type RequirementOf<Runtime> =
  Runtime extends ToolRuntime<
    infer Pkg,
    infer Id,
    infer Plugin extends AnyPlugin,
    infer Deps extends Dependencies
  >
    ? Handler<Pkg, Id, Plugin> | DependencyServices<Deps>
    : never;

export type RuntimeHandlerOf<Runtime> =
  Runtime extends ToolRuntime<
    any,
    any,
    infer Plugin extends AnyPlugin,
    infer Deps extends Dependencies
  >
    ? RuntimeHandler<Plugin, DependencyServices<Deps>>
    : never;

type Options<Deps extends Dependencies = Dependencies> = { readonly dependencies?: Deps };

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Plugin extends AnyPlugin,
    const Deps extends Dependencies = readonly [],
  >(
    plugin: Plugin,
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): ToolRuntime<Pkg, Id, Plugin, Deps>;

  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): <Plugin extends AnyPlugin>(plugin: Plugin) => ToolRuntime<Pkg, Id, Plugin, Deps>;
};

export const make: Make = dual(
  (args) => Predicate.isObject(args[0]) && ToolPlugin.ToolPluginTypeId in args[0],
  <
    const Pkg extends string,
    const Id extends string,
    Plugin extends AnyPlugin,
    const Deps extends Dependencies = readonly [],
  >(
    plugin: Plugin,
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): ToolRuntime<Pkg, Id, Plugin, Deps> => {
    const dependencies = options?.dependencies ?? [];

    // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
    return new ToolRuntime({
      packageName,
      id,
      plugin,
      dependencies: dependencies as Deps,
    });
  },
);
