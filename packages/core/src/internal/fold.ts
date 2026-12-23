import { type DateTime, Predicate, Stream } from "effect";
import { Response } from "effect/ai";
import type { Mutable } from "effect/Types";

import type * as Extkits from "#/ExtensionKits.ts";
import * as Session from "#/Session.ts";
import type * as StreamingSession from "#/StreamingSession.ts";
import type * as Trajectory from "#/Trajectory.ts";

type ResponsePartOf<Extkits extends Extkits.Any> = Session.ResponsePart<
  Extkits["tool"],
  Extkits["response"]
>;

type Assembly = {
  readonly sessionId: number;
  readonly start:
    | Response.TextStartPart
    | Response.ReasoningStartPart
    | Response.ToolParamsStartPart;
  metadata?: Mutable<Response.ProviderMetadata>;
  text: string;
  timestamp: DateTime.Utc;
};

const initialState = () => {
  const text = new Map<number, Map<string, Assembly>>();
  const reasoning = new Map<number, Map<string, Assembly>>();
  const tools = new Map<number, Map<string, Assembly>>();

  return {
    "text-start": text,
    "text-delta": text,
    "text-end": text,
    "reasoning-start": reasoning,
    "reasoning-delta": reasoning,
    "reasoning-end": reasoning,
    "tool-params-start": tools,
    "tool-params-delta": tools,
    "tool-params-end": tools,
    pendingText: new Set<Assembly>(),
  };
};

type State = ReturnType<typeof initialState>;

const mergeMetadata = (assembly: Assembly, delta: Response.ProviderMetadata): void => {
  for (const key in delta) {
    if (!Object.hasOwn(delta, key)) continue;

    const metadata = (assembly.metadata ??= Object.create(null));
    const previous = metadata[key];
    const value = delta[key];

    metadata[key] = Predicate.isObject(value)
      ? Object.assign(Predicate.isObject(previous) ? previous : Object.create(null), value)
      : value;
  }
};

const finish = ({ start, text, metadata }: Assembly) => {
  switch (start.type) {
    case "text-start":
      return Response.makePart("text", { text, metadata });
    case "reasoning-start":
      return Response.makePart("reasoning", { text, metadata });
    case "tool-params-start": {
      let params: unknown;

      try {
        params = JSON.parse(text);
      } catch {
        params = text;
      }

      return Response.makePart("tool-call", {
        id: start.id,
        name: start.name,
        params,
        providerExecuted: start.providerExecuted,
        metadata,
      });
    }
  }
};

const responsePart = <Extkits extends Extkits.Any>(
  assembly: Assembly,
): ResponsePartOf<Extkits> => ({
  ...Session.ResponsePartMeta.make({
    sessionId: assembly.sessionId,
    timestamp: assembly.timestamp,
  }),
  // SAFETY: folded responses contain only the core response parts stored in sessions.
  response: finish(assembly) as ResponsePartOf<Extkits>["response"],
});

const advance = (
  state: State,
  { sessionId, timestamp, response }: StreamingSession.StreamingResponsePart,
): Assembly | undefined => {
  const { id, type, metadata } = response;
  const sessions = state[type];
  let parts = sessions.get(sessionId);

  if (type === "text-start" || type === "reasoning-start" || type === "tool-params-start") {
    if (parts === undefined) {
      parts = new Map();
      sessions.set(sessionId, parts);
    }

    const assembly: Assembly = { sessionId, start: response, text: "", timestamp };

    mergeMetadata(assembly, metadata);

    if (type === "text-start") {
      const previous = parts.get(id);

      if (previous !== undefined) state.pendingText.delete(previous);

      state.pendingText.add(assembly);
    }

    parts.set(id, assembly);

    return;
  }

  if (parts === undefined) return;

  const assembly = parts.get(id);

  if (assembly === undefined) return;

  assembly.timestamp = timestamp;
  mergeMetadata(assembly, metadata);

  if ("delta" in response) {
    assembly.text += response.delta;

    return;
  }

  parts.delete(id);

  // Keeping one empty map avoids allocating a new one per response in a single session.
  if (parts.size === 0 && sessions.size > 1) sessions.delete(sessionId);

  if (type === "text-end") state.pendingText.delete(assembly);

  return assembly;
};

export const foldResponses = <
  Extkits extends Extkits.Any,
  E,
  R,
  Part extends Trajectory.TrajectoryParts<Extkits>,
>(
  stream: Stream.Stream<Part | StreamingSession.StreamingResponsePart, E, R>,
): Stream.Stream<Part | ResponsePartOf<Extkits>, E, R> =>
  stream.pipe(
    Stream.mapAccumArray(
      initialState,
      (state, chunk) => {
        const parts: Array<Part | ResponsePartOf<Extkits>> = [];

        for (const part of chunk) {
          if (!Predicate.isTagged(part, "StreamingResponse")) {
            parts.push(part);
            continue;
          }

          const assembly = advance(state, part);

          if (assembly !== undefined) parts.push(responsePart<Extkits>(assembly));
        }

        return [state, parts];
      },
      {
        onHalt: ({ pendingText }) => {
          const parts: Array<ResponsePartOf<Extkits>> = [];

          for (const assembly of pendingText) {
            if (assembly.text.length > 0) parts.push(responsePart<Extkits>(assembly));
          }

          return parts;
        },
      },
    ),
  );
