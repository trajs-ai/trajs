import { Schema, Stream } from "effect";
import { Response } from "effect/ai";

import * as Extkits from "#/ExtensionKits.ts";
import { foldResponses } from "#/internal/fold.ts";
import { TimestampString } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";

export type StreamingResponse =
  | Response.TextStartPart
  | Response.TextDeltaPart
  | Response.TextEndPart
  | Response.ReasoningStartPart
  | Response.ReasoningDeltaPart
  | Response.ReasoningEndPart
  | Response.ToolParamsStartPart
  | Response.ToolParamsDeltaPart
  | Response.ToolParamsEndPart;

export type StreamingResponseEncoded =
  | Response.TextStartPartEncoded
  | Response.TextDeltaPartEncoded
  | Response.TextEndPartEncoded
  | Response.ReasoningStartPartEncoded
  | Response.ReasoningDeltaPartEncoded
  | Response.ReasoningEndPartEncoded
  | Response.ToolParamsStartPartEncoded
  | Response.ToolParamsDeltaPartEncoded
  | Response.ToolParamsEndPartEncoded;

export const StreamingResponse: Schema.Union<
  readonly [
    typeof Response.TextStartPart,
    typeof Response.TextDeltaPart,
    typeof Response.TextEndPart,
    typeof Response.ReasoningStartPart,
    typeof Response.ReasoningDeltaPart,
    typeof Response.ReasoningEndPart,
    typeof Response.ToolParamsStartPart,
    typeof Response.ToolParamsDeltaPart,
    typeof Response.ToolParamsEndPart,
  ]
> = Schema.Union([
  Response.TextStartPart,
  Response.TextDeltaPart,
  Response.TextEndPart,
  Response.ReasoningStartPart,
  Response.ReasoningDeltaPart,
  Response.ReasoningEndPart,
  Response.ToolParamsStartPart,
  Response.ToolParamsDeltaPart,
  Response.ToolParamsEndPart,
]).annotate({ identifier: "StreamingResponse" }) satisfies Schema.Codec<
  StreamingResponse,
  StreamingResponseEncoded
>;

export type StreamingResponsePart = Readonly<{
  _tag: "StreamingResponse";
  sessionId: number;
  timestamp: TimestampString;
  response: StreamingResponse;
}>;

export type StreamingResponsePartEncoded = Readonly<{
  _tag: "StreamingResponse";
  sessionId: number;
  timestamp: string;
  response: StreamingResponseEncoded;
}>;

export const StreamingResponsePart: Schema.TaggedStruct<
  "StreamingResponse",
  {
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampString;
    readonly response: typeof StreamingResponse;
  }
> = Schema.TaggedStruct("StreamingResponse", {
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  response: StreamingResponse,
}).annotate({ identifier: "StreamingResponsePart" }) satisfies Schema.Codec<
  StreamingResponsePart,
  StreamingResponsePartEncoded
>;

export type StreamingSessionParts<Extkits extends Extkits.Any> =
  | Session.SessionParts<Extkits>
  | StreamingResponsePart;

export type StreamingSessionPartsEncoded =
  | Session.SessionPartsEncoded
  | StreamingResponsePartEncoded;

export type StreamingSessionPartsDecodingServices<Extkits extends Extkits.Any> =
  Session.SessionPartsDecodingServices<Extkits>;

export type StreamingSessionPartsEncodingServices<Extkits extends Extkits.Any> =
  Session.SessionPartsEncodingServices<Extkits>;

export const StreamingSessionParts = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  StreamingSessionParts<Extkits>,
  StreamingSessionPartsEncoded,
  StreamingSessionPartsDecodingServices<Extkits>,
  StreamingSessionPartsEncodingServices<Extkits>
> =>
  Schema.Union([Session.SessionParts(extkits), StreamingResponsePart]) satisfies Schema.Codec<
    StreamingSessionParts<Extkits>,
    StreamingSessionPartsEncoded,
    StreamingSessionPartsDecodingServices<Extkits>,
    StreamingSessionPartsEncodingServices<Extkits>
  >;

export type StreamingSession<Extkits extends Extkits.Any, E, R> = Stream.Stream<
  StreamingSessionParts<Extkits>,
  E,
  R
>;

export const fold = <Extkits extends Extkits.Any, E, R>(
  stream: StreamingSession<Extkits, E, R>,
): Session.Session<Extkits, E, R> => foldResponses(stream);
