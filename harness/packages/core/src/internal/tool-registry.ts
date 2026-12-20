import { Tool, type Toolkit } from "@trajs/core";
import { Effect, Option, Schema, Stream } from "effect";
import * as AiError from "effect/ai/AiError";

type Tools = Record<string, Tool.Any>;

type Call<T extends Tools> = <Name extends keyof T & string>(
  name: Name,
  params: Tool.Parameters<T[Name]>,
  toolCallId?: string,
) => Effect.Effect<
  Tool.Success<T[Name]>,
  Tool.Failure<T[Name]> | AiError.AiError,
  Tool.HandlerServices<T[Name]> | T[Name]["parametersSchema"]["EncodingServices"]
>;

const isExecutionFailure = Schema.is(Tool.ExecutionFailure);

const error = (method: string, reason: AiError.AiErrorReason) =>
  AiError.make({ module: "ToolRegistry", method, reason });

export const notFound = (tools: Tools, name: string, method: "handle" | "call") =>
  error(
    `${name}.${method}`,
    new AiError.ToolNotFoundError({ toolName: name, availableTools: Object.keys(tools) }),
  );

export const makeCall = <T extends Tools>(toolkit: Toolkit.WithHandler<T>): Call<T> =>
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
