import { Predicate, Result, Stream } from "effect";
import type * as Response from "effect/ai/Response";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as Session from "#/Session.ts";

export type ToolCallOf = Response.ToolCallPart<string, unknown>;

export type ToolResultOf = Response.ToolResultPart<string, unknown, unknown>;

export type ToolTurn = Readonly<{
  call: ToolCallOf;
  result: ToolResultOf;
}>;

const isToolCall = (response: { readonly type: string }): response is ToolCallOf =>
  response.type === "tool-call";

const isToolResult = (response: { readonly type: string }): response is ToolResultOf =>
  response.type === "tool-result";

export const toolCalls = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: Session.Session<Extkits, E, R>,
): Stream.Stream<ToolCallOf, E, R> =>
  stream.pipe(
    Stream.filterMap((part) =>
      Predicate.isTagged(part, "Response") && isToolCall(part.response)
        ? Result.succeed(part.response)
        : Result.failVoid,
    ),
  );

export const toolTurns = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: Session.Session<Extkits, E, R>,
): Stream.Stream<ToolTurn, E, R> =>
  stream.pipe(
    Stream.mapAccum(
      () => new Map<string, ToolCallOf>(),
      (calls, part) => {
        if (!Predicate.isTagged(part, "Response")) return [calls, []];

        const response = part.response;

        if (isToolCall(response)) {
          calls.set(response.id, response);

          return [calls, []];
        }

        if (!isToolResult(response) || response.preliminary) return [calls, []];

        const call = calls.get(response.id);

        if (call === undefined) return [calls, []];

        calls.delete(response.id);

        return [calls, [{ call, result: response }]];
      },
    ),
  );
