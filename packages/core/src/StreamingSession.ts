import { Schema, Stream } from "effect";

import type * as ExtKits from "#/ExtensionKits.ts";
import { foldResponses } from "#/internal/fold.ts";
import { TimestampString, Uuid } from "#/internal/schema.ts";
import * as Response from "#/Response.ts";
import type * as RespExtKit from "#/ResponseExtensionKit.ts";
import * as Session from "#/Session.ts";

type End = { readonly type: "text-end" | "reasoning-end" | "tool-params-end" };

type StreamingResponseChunkPart = Readonly<{
  _tag: "StreamingResponse";
  uuid?: string;
  sessionId: number;
  timestamp: TimestampString;
  response: Exclude<Response.StreamingResponse<RespExtKit.Empty["exts"]>, End>;
}>;

type StreamingResponseEndPart<RespExtkit extends RespExtKit.Any> = Readonly<{
  _tag: "StreamingResponse";
  uuid: string;
  sessionId: number;
  timestamp: TimestampString;
  response: Extract<Response.StreamingResponse<RespExtkit["exts"]>, End>;
}>;

export type StreamingResponsePart<RespExtkit extends RespExtKit.Any> =
  | StreamingResponseChunkPart
  | StreamingResponseEndPart<RespExtkit>;

export type StreamingResponsePartEncoded = Readonly<{
  _tag: "StreamingResponse";
  sessionId: number;
  timestamp: string;
}> &
  (
    | Readonly<{ uuid?: string; response: Exclude<Response.StreamingResponseEncoded, End> }>
    | Readonly<{ uuid: string; response: Extract<Response.StreamingResponseEncoded, End> }>
  );

const responseParts = <RespExtkit extends RespExtKit.Any>(response: RespExtkit) => {
  const [chunks, ends] = Response.StreamingResponse<RespExtkit["exts"]>(response.exts).members;
  const fields = { sessionId: Schema.Finite, timestamp: TimestampString };

  return [
    Schema.TaggedStruct("StreamingResponse", {
      ...fields,
      uuid: Schema.optional(Uuid),
      response: chunks,
    }),
    Schema.TaggedStruct("StreamingResponse", { ...fields, uuid: Uuid, response: ends }),
  ] as const;
};

export const StreamingResponsePart = <RespExtkit extends RespExtKit.Any>({
  response,
}: {
  response: RespExtkit;
}): Schema.Union<ReturnType<typeof responseParts<RespExtkit>>> =>
  Schema.Union(responseParts(response)).annotate({
    identifier: "StreamingResponsePart",
  }) satisfies Schema.Codec<
    StreamingResponsePart<RespExtkit>,
    StreamingResponsePartEncoded,
    Response.ResponseDecodingServices<RespExtkit["exts"]>,
    Response.ResponseEncodingServices<RespExtkit["exts"]>
  >;

export type StreamingSessionParts<Extkits extends ExtKits.Any> =
  | Session.SessionParts<Extkits>
  | StreamingResponsePart<Extkits["response"]>;

export type StreamingSessionPartsEncoded =
  | Session.SessionPartsEncoded
  | StreamingResponsePartEncoded;

export type StreamingSessionPartsDecodingServices<Extkits extends ExtKits.Any> =
  Session.SessionPartsDecodingServices<Extkits>;

export type StreamingSessionPartsEncodingServices<Extkits extends ExtKits.Any> =
  Session.SessionPartsEncodingServices<Extkits>;

export const StreamingSessionParts = <Extkits extends ExtKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  StreamingSessionParts<Extkits>,
  StreamingSessionPartsEncoded,
  StreamingSessionPartsDecodingServices<Extkits>,
  StreamingSessionPartsEncodingServices<Extkits>
> =>
  Schema.Union([
    Session.SessionParts(extkits),
    StreamingResponsePart<Extkits["response"]>(extkits),
  ]) satisfies Schema.Codec<
    StreamingSessionParts<Extkits>,
    StreamingSessionPartsEncoded,
    StreamingSessionPartsDecodingServices<Extkits>,
    StreamingSessionPartsEncodingServices<Extkits>
  >;

export type StreamingSession<Extkits extends ExtKits.Any, E = never, R = never> = Stream.Stream<
  StreamingSessionParts<Extkits>,
  E,
  R
>;

export const fold = <Extkits extends ExtKits.Any, E, R>(
  stream: StreamingSession<Extkits, E, R>,
): Session.Session<Extkits, E, R> => foldResponses(stream);

export const parts = <Extkits extends ExtKits.Any>(extkits: Extkits) => {
  const [chunk, end] = responseParts<Extkits["response"]>(extkits.response);

  return {
    ...Session.parts(extkits),
    streamingResponse: (input: (typeof chunk)["~type.make.in"]) => chunk.make(input),
    streamingResponseEnd: (input: (typeof end)["~type.make.in"]) => end.make(input),
  };
};
