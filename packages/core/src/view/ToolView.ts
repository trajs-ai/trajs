import { Predicate, Result, Stream } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as Response from "#/Response.ts";
import type * as Session from "#/Session.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

// A stored response may call a tool the reading toolkit does not declare, so a
// call carries no parameter type.
export type ToolCallOf = Response.ToolCallPart<string, unknown>;

export type ToolResultOf = Response.ToolResultPart<string, unknown, unknown>;

export type ToolTurn = Readonly<{
  call: ToolCallOf;
  result: ToolResultOf;
}>;

export const toolCalls = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: Session.SessionStream<Extkits, E, R>,
): Stream.Stream<ToolCallOf, TrajectoryError | E, R> =>
  stream.pipe(
    Stream.filterMap((part) =>
      Predicate.isTagged(part, "Response") && part.response.type === "tool-call"
        ? Result.succeed(part.response)
        : Result.failVoid,
    ),
  );

// A preliminary result states a call still running, so it pairs with nothing.
export const toolTurns = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: Session.SessionStream<Extkits, E, R>,
): Stream.Stream<ToolTurn, TrajectoryError | E, R> =>
  stream.pipe(
    Stream.mapAccum(
      () => new Map<string, ToolCallOf>(),
      (calls, part) => {
        if (!Predicate.isTagged(part, "Response")) return [calls, []];

        const response = part.response;

        if (response.type === "tool-call") {
          calls.set(response.id, response);

          return [calls, []];
        }

        if (response.type !== "tool-result" || response.preliminary) return [calls, []];

        const call = calls.get(response.id);

        if (call === undefined) return [calls, []];

        calls.delete(response.id);

        return [calls, [{ call, result: response }]];
      },
    ),
  );
