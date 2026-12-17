import { Tool, type Toolkit } from "@trajs/core";
import { Effect, Effectable, Option, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";

import type { PluginError } from "#/PluginError.ts";
import type * as ToolRegistry from "#/ToolRegistry.ts";

export const ToolRuntimeTypeId = "~trajs/harness/ToolRuntime";

type Tools = Record<string, Tool.Any>;

type Registered<Registry extends ToolRegistry.ToolRegistry> = Effect.Success<Registry>["tools"];

interface RuntimeTools<T extends Tools> extends Toolkit.WithHandler<T> {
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

const callError = (reason: AiError.AiErrorReason) =>
  AiError.make({ module: "ToolRuntime", method: "call", reason });

const invalidResult = (toolName: string, description: string) =>
  callError(new AiError.InvalidToolResultError({ toolName, description }));

const isExecutionFailure = Schema.is(Tool.ExecutionFailure);

const withCall = <T extends Tools>({ tools, handle }: Toolkit.WithHandler<T>): RuntimeTools<T> => ({
  tools,
  handle,
  call: (name, params, toolCallId) =>
    Effect.gen(function* () {
      type Selected = T[typeof name];

      if (!Object.hasOwn(tools, name)) {
        return yield* callError(
          new AiError.ToolNotFoundError({ toolName: name, availableTools: Object.keys(tools) }),
        );
      }

      const codec = Schema.toCodecJson<Selected["parametersSchema"]>(tools[name].parametersSchema);

      const encoded = yield* Schema.encodeEffect(codec)(params).pipe(
        Effect.mapError(({ message }) =>
          callError(
            new AiError.ToolParameterValidationError({ toolName: name, description: message }),
          ),
        ),
      );

      const output = yield* handle(name, encoded, toolCallId).pipe(Effect.flatMap(Stream.runLast));

      if (Option.isNone(output) || output.value.preliminary) {
        return yield* invalidResult(name, "Missing final result");
      }

      // SAFETY: Toolkit marks failed calls with isFailure but types result as a union.
      const final = output.value as
        | {
            isFailure: true;
            result: Tool.Failure<Selected> | AiError.AiError | typeof Tool.ExecutionFailure.Type;
          }
        | { isFailure: false; result: Tool.Success<Selected> };

      if (!final.isFailure) return final.result;

      if (isExecutionFailure(final.result)) return yield* invalidResult(name, final.result.reason);

      return yield* Effect.fail(final.result);
    }),
});

export type RuntimeHandler<
  Registry extends ToolRegistry.ToolRegistry,
  Expose extends Tools,
  R = never,
> = (
  registry: RuntimeTools<Registered<Registry>>,
) => Toolkit.HandlersFrom<Expose> | Effect.Effect<Toolkit.HandlersFrom<Expose>, PluginError, R>;

export class ToolRuntime<
  Pkg extends string,
  Id extends string,
  Registry extends ToolRegistry.ToolRegistry,
  Expose extends Tools,
  R = never,
> extends Effectable.Class<Toolkit.WithHandler<Expose>, PluginError, R> {
  readonly [ToolRuntimeTypeId]: typeof ToolRuntimeTypeId = ToolRuntimeTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly registry: Registry;
  readonly expose: Toolkit.Toolkit<Expose>;
  readonly handlers: RuntimeHandler<Registry, Expose, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly registry: Registry;
    readonly expose: Toolkit.Toolkit<Expose>;
    readonly handlers: RuntimeHandler<Registry, Expose, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.registry = options.registry;
    this.expose = options.expose;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Toolkit.WithHandler<Expose>, PluginError, R> {
    const { registry, expose, handlers } = this;

    return registry.pipe(
      Effect.map(withCall<Registered<Registry>>),
      Effect.flatMap((tools) => expose.toHandlers(handlers(tools))),
      Effect.flatMap((context) => expose.pipe(Effect.provideContext(context))),
    );
  }
}

export type Any = ToolRuntime<string, string, any, any, any>;

export const make =
  <const Pkg extends string, const Id extends string>(packageName: Pkg, id: Id) =>
  <Registry extends ToolRegistry.ToolRegistry, Expose extends Tools, R = never>(
    registry: Registry,
    expose: Toolkit.Toolkit<Expose>,
    handlers: RuntimeHandler<Registry, Expose, R>,
  ): ToolRuntime<Pkg, Id, Registry, Expose, R> =>
    new ToolRuntime({ packageName, id, registry, expose, handlers });
