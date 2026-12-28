import { type DateTime, Predicate, type Schema, Stream } from "effect";
import type { Response } from "effect/ai";
import type { Mutable } from "effect/Types";

import type * as ExtKits from "#/ExtensionKits.ts";
import type { ToolCallParts } from "#/Response.ts";
import * as Session from "#/Session.ts";
import type * as StreamingSession from "#/StreamingSession.ts";
import type * as Trajectory from "#/Trajectory.ts";

type ResponsePartOf<Extkits extends ExtKits.Any> = Session.ResponsePart<
  Extkits["tool"],
  Extkits["response"]
>;

type StreamingResponsePartOf<Extkits extends ExtKits.Any> = StreamingSession.StreamingResponsePart<
  Extkits["response"]
>;

type Assembly = {
  readonly start:
    | Response.TextStartPart
    | Response.ReasoningStartPart
    | Response.ToolParamsStartPart;
  readonly startTimestamp: DateTime.Utc;
  metadata?: Mutable<Response.ProviderMetadata>;
  text: string;
};

const initialState = () => {
  const text = new Map<string, Assembly>();
  const reasoning = new Map<string, Assembly>();
  const tools = new Map<string, Assembly>();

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
  };
};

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

const parseParams = (text: string): Schema.Json => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const advance = <Extkits extends ExtKits.Any>(
  state: ReturnType<typeof initialState>,
  { sessionId, timestamp, uuid, response }: StreamingResponsePartOf<Extkits>,
): ResponsePartOf<Extkits> | undefined => {
  const { type } = response;
  const parts = state[type];
  const key = `${sessionId}:${response.id}`;

  if (type === "text-start" || type === "reasoning-start" || type === "tool-params-start") {
    const assembly: Assembly = { start: response, startTimestamp: timestamp, text: "" };

    mergeMetadata(assembly, response.metadata);
    parts.set(key, assembly);

    return;
  }

  const assembly = parts.get(key);

  if (assembly === undefined) return;

  mergeMetadata(assembly, response.metadata);

  if ("delta" in response) {
    assembly.text += response.delta;

    return;
  }

  parts.delete(key);

  if (uuid === undefined) return;

  const { start, startTimestamp, text, metadata = response.metadata } = assembly;
  const { id, ...end } = response;
  const meta = Session.ResponsePartMeta.make({ uuid, sessionId, timestamp, startTimestamp });

  switch (end.type) {
    case "text-end":
      return { ...meta, response: { ...end, type: "text", text, metadata } };
    case "reasoning-end":
      return { ...meta, response: { ...end, type: "reasoning", text, metadata } };
    case "tool-params-end":
      if (start.type !== "tool-params-start") return;

      return {
        ...meta,
        // SAFETY: the stream supplies the tool name and parameters for the session's tool kit.
        response: {
          ...end,
          type: "tool-call",
          id,
          name: start.name,
          providerExecuted: start.providerExecuted,
          params: parseParams(text),
          metadata,
        } as ToolCallParts<Extkits["tool"]["exts"], Extkits["response"]["exts"]>,
      };
  }
};

export const foldResponses = <
  Extkits extends ExtKits.Any,
  E,
  R,
  Part extends Trajectory.TrajectoryParts<Extkits>,
>(
  stream: Stream.Stream<NoInfer<Part> | StreamingResponsePartOf<Extkits>, E, R>,
): Stream.Stream<Part | ResponsePartOf<Extkits>, E, R> =>
  stream.pipe(
    Stream.mapAccumArray(initialState, (state, chunk) => {
      const parts: Array<Part | ResponsePartOf<Extkits>> = [];

      for (const part of chunk) {
        const folded = Predicate.isTagged(part, "StreamingResponse")
          ? advance<Extkits>(state, part)
          : part;

        if (folded !== undefined) parts.push(folded);
      }

      return [state, parts];
    }),
  );
