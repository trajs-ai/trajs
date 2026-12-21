import type { Tool, Toolkit } from "@trajs/core";
import { Effect, Option, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";

import * as ToolRegistry from "#/ToolRegistry.ts";

export const ToolRuntimeTypeId = "~trajs/harness/ToolRuntime";

type Tools = Record<string, Tool.Any>;

type RuntimeInput<T extends Tools> = Readonly<{
  tools: Readonly<T>;
  invoke: (
    name: string,
    params: Schema.Json,
    toolCallId?: string,
  ) => Effect.Effect<Schema.Json, Tool.FailureResult<T[keyof T & string]> | AiError.AiError>;
}>;

const callError = (name: string, availableTools: ReadonlyArray<string>) =>
  AiError.make({
    module: "ToolRuntime",
    method: `${name}.invoke`,
    reason: new AiError.ToolNotFoundError({ toolName: name, availableTools }),
  });

const runtimeInput = <T extends Tools>(source: Toolkit.WithHandler<T>) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Tool.HandlerServices<T[keyof T & string]>>();

    const invoke: RuntimeInput<T>["invoke"] = (name, params, toolCallId) => {
      if (!Object.hasOwn(source.tools, name)) {
        return Effect.fail(callError(name, Object.keys(source.tools)));
      }

      return Effect.gen(function* () {
        const output = yield* source
          .handle<keyof T & string>(name, params, toolCallId)
          .pipe(Effect.flatMap(Stream.runLast));

        if (Option.isNone(output) || output.value.preliminary) {
          return yield* Effect.die(new Error(`Tool "${name}" completed without a final result`));
        }

        const result = output.value;

        if (result.isFailure) {
          // SAFETY: Toolkit marks failure results with isFailure.
          return yield* Effect.fail(result.result as Tool.FailureResult<T[keyof T & string]>);
        }

        return yield* Schema.decodeUnknownEffect(Schema.Json)(result.encodedResult).pipe(
          Effect.orDie,
        );
      }).pipe(Effect.provideContext(context));
    };

    return { tools: source.tools, invoke };
  });

type WithSource<A> = <Source extends Tools>(source: RuntimeInput<Source>) => A;

export type RuntimeHandler<Expose extends Tools, E = never, R = never> = WithSource<
  Toolkit.HandlersFrom<Expose> | Effect.Effect<Toolkit.HandlersFrom<Expose>, E, R>
>;

type ExposeToolkit<T extends Tools> =
  | Toolkit.Toolkit<T>
  | ((tools: Readonly<Tools>) => Toolkit.Toolkit<T>);

export class ToolRuntime<
  Pkg extends string,
  Id extends string,
  Expose extends Tools,
  E = never,
  R = never,
> {
  readonly [ToolRuntimeTypeId]: typeof ToolRuntimeTypeId = ToolRuntimeTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly toolkit: ExposeToolkit<Expose>;
  readonly handlers: RuntimeHandler<Expose, E, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly toolkit: ExposeToolkit<Expose>;
    readonly handlers: RuntimeHandler<Expose, E, R>;
  }) {
    this.packageName = options.packageName;
    this.id = options.id;
    this.toolkit = options.toolkit;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  readonly expose = <Source extends Tools, E1 = never, R1 = never>(
    source: Toolkit.WithHandler<Source> | Effect.Effect<Toolkit.WithHandler<Source>, E1, R1>,
  ): Effect.Effect<
    Toolkit.WithHandler<Expose>,
    E1 | E,
    R1 | R | Tool.HandlerServices<Source[keyof Source & string]>
  > => {
    const { toolkit, handlers } = this;

    return Effect.gen(function* () {
      const input = yield* runtimeInput(Effect.isEffect(source) ? yield* source : source);
      const exposed = Effect.isEffect(toolkit) ? toolkit : toolkit(input.tools);
      const context = yield* exposed.toHandlers(handlers(input));

      return yield* exposed.pipe(Effect.provideContext(context));
    });
  };
}

export type Any = ToolRuntime<string, string, any, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Expose extends Tools,
  E = never,
  R = never,
>(
  packageName: Pkg,
  id: Id,
  toolkit: ExposeToolkit<Expose>,
  handlers: RuntimeHandler<Expose, E, R>,
): ToolRuntime<Pkg, Id, Expose, E, R> => new ToolRuntime({ packageName, id, toolkit, handlers });

export const toRegistry = <Pkg extends string, Id extends string, Expose extends Tools, E, R>(
  runtime: ToolRuntime<Pkg, Id, Expose, E, R>,
): ToolRegistry.ToolRegistry<{}, Expose, E, R, never> => {
  const toolkit = Effect.isEffect(runtime.toolkit) ? runtime.toolkit : runtime.toolkit({});

  return ToolRegistry.transform(ToolRegistry.empty, toolkit, (source) =>
    Effect.gen(function* () {
      const input = yield* runtimeInput(source);
      const result = runtime.handlers(input);

      return yield* Effect.isEffect(result) ? result : Effect.succeed(result);
    }),
  );
};
