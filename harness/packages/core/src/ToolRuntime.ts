import type { Tool, Toolkit } from "@trajs/core";
import { Context, Effect, Effectable, Layer, Option, Predicate, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";
import { dual } from "effect/Function";

import type { Dependencies, DependencyServices } from "#/internal/service.ts";
import type { PluginError } from "#/PluginError.ts";

export const ToolRuntimeTypeId = "~trajs/harness/ToolRuntime";

type Tools = Record<string, Tool.Any>;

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

export type RuntimeHandler<Expose extends Tools, R = never> = <Source extends Tools>(
  source: RuntimeInput<Source>,
) => Toolkit.HandlersFrom<Expose> | Effect.Effect<Toolkit.HandlersFrom<Expose>, PluginError, R>;

type RuntimeHandlerEffect<Expose extends Tools, R = never> = Effect.Effect<
  RuntimeHandler<Expose, R>,
  PluginError,
  R
>;

type OnRuntime<Expose extends Tools, R> =
  | RuntimeHandler<Expose, R>
  | RuntimeHandlerEffect<Expose, R>;

type RuntimeBuilder<Expose extends Tools> = <Source extends Tools>(
  toolkit: Toolkit.Toolkit<Source>,
) => Effect.Effect<Toolkit.WithHandler<Expose>, PluginError, SourceServices<Source>>;

type ExposeToolkit<T extends Tools> =
  | Toolkit.Toolkit<T>
  | ((tools: Readonly<Tools>) => Toolkit.Toolkit<T>);

export interface Handler<Pkg extends string, Id extends string, Expose extends Tools> {
  readonly _: unique symbol;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly expose: Expose;
}

export class ToolRuntime<
  Pkg extends string,
  Id extends string,
  Expose extends Tools,
  Deps extends Dependencies = readonly [],
> extends Effectable.Class<
  RuntimeBuilder<Expose>,
  PluginError,
  Handler<Pkg, Id, Expose> | DependencyServices<Deps>
> {
  readonly [ToolRuntimeTypeId]: typeof ToolRuntimeTypeId = ToolRuntimeTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly toolkit: ExposeToolkit<Expose>;
  readonly dependencies: Deps;
  readonly handler: Context.Service<
    Handler<Pkg, Id, Expose>,
    RuntimeHandlerEffect<Expose, DependencyServices<Deps>>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly toolkit: ExposeToolkit<Expose>;
    readonly dependencies: Deps;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.toolkit = options.toolkit;
    this.dependencies = options.dependencies;
    this.handler = Context.Service(`${ToolRuntimeTypeId}/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    RuntimeBuilder<Expose>,
    PluginError,
    Handler<Pkg, Id, Expose> | DependencyServices<Deps>
  > {
    const { toolkit: exposeToolkit, handler } = this;

    return Effect.gen(function* () {
      const onRuntime = yield* handler.pipe(Effect.flatten);
      const context = yield* Effect.context<DependencyServices<Deps>>();

      return Effect.fnUntraced(function* <Source extends Tools>(toolkit: Toolkit.Toolkit<Source>) {
        const source = yield* Effect.context<SourceServices<Source>>();

        const exposed = Effect.isEffect(exposeToolkit)
          ? exposeToolkit
          : exposeToolkit(toolkit.tools);

        const input = yield* runtimeInput(toolkit, source);
        const handlers = onRuntime(input);

        const handlerContext = yield* exposed.toHandlers(
          Effect.isEffect(handlers) ? handlers.pipe(Effect.provideContext(context)) : handlers,
        );

        return yield* exposed.pipe(Effect.provideContext(handlerContext));
      });
    });
  }

  toHandlers(
    onRuntime: OnRuntime<Expose, DependencyServices<Deps>>,
  ): Effect.Effect<Context.Context<Handler<Pkg, Id, Expose>>> {
    const effect = Effect.isEffect(onRuntime) ? onRuntime : Effect.succeed(onRuntime);

    return Effect.succeed(Context.make(this.handler, effect));
  }

  toLayer(
    onRuntime: OnRuntime<Expose, DependencyServices<Deps>>,
  ): Layer.Layer<Handler<Pkg, Id, Expose>> {
    return Layer.effectContext(this.toHandlers(onRuntime));
  }
}

export type Any = ToolRuntime<string, string, any, any>;

export type ExposeOf<Runtime> =
  Runtime extends ToolRuntime<any, any, infer Expose extends Tools, any> ? Expose : never;

export type RequirementOf<Runtime> =
  Runtime extends ToolRuntime<infer Pkg, infer Id, infer Expose, infer Deps extends Dependencies>
    ? Handler<Pkg, Id, Expose> | DependencyServices<Deps>
    : never;

export type RuntimeHandlerOf<Runtime> =
  Runtime extends ToolRuntime<any, any, infer Expose extends Tools, infer Deps extends Dependencies>
    ? RuntimeHandler<Expose, DependencyServices<Deps>>
    : never;

type Options<Deps extends Dependencies = Dependencies> = { readonly dependencies?: Deps };

type Make = {
  <
    const Pkg extends string,
    const Id extends string,
    Expose extends Tools,
    const Deps extends Dependencies = readonly [],
  >(
    toolkit: ExposeToolkit<Expose>,
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): ToolRuntime<Pkg, Id, Expose, Deps>;
  <
    const Pkg extends string,
    const Id extends string,
    const Deps extends Dependencies = readonly [],
  >(
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): <Expose extends Tools>(toolkit: ExposeToolkit<Expose>) => ToolRuntime<Pkg, Id, Expose, Deps>;
};

export const make: Make = dual(
  (args) => Predicate.isFunction(args[0]) || Effect.isEffect(args[0]),
  <
    const Pkg extends string,
    const Id extends string,
    Expose extends Tools,
    const Deps extends Dependencies = readonly [],
  >(
    toolkit: ExposeToolkit<Expose>,
    packageName: Pkg,
    id: Id,
    options?: Options<Deps>,
  ): ToolRuntime<Pkg, Id, Expose, Deps> => {
    const dependencies = options?.dependencies ?? [];

    // SAFETY: when dependencies are omitted, `Deps` defaults to the empty tuple.
    return new ToolRuntime({
      packageName,
      id,
      toolkit,
      dependencies: dependencies as Deps,
    });
  },
);
