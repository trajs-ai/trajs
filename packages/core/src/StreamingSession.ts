import { Schema, Stream } from "effect";

import * as Extkits from "#/ExtensionKits.ts";
import { foldResponses } from "#/internal/fold.ts";
import { TimestampString, Uuid } from "#/internal/schema.ts";
import * as Response from "#/Response.ts";
import * as RespExtkit from "#/ResponseExtensionKit.ts";
import * as Session from "#/Session.ts";

export type StreamingResponsePart<RespExtkit extends RespExtkit.Any> = Readonly<{
  _tag: "StreamingResponse";
  uuid?: string;
  sessionId: number;
  timestamp: TimestampString;
  response: Response.StreamingResponse<RespExtkit["exts"]>;
}>;

export type StreamingResponsePartEncoded = Readonly<{
  _tag: "StreamingResponse";
  uuid?: string;
  sessionId: number;
  timestamp: string;
  response: Response.StreamingResponseEncoded;
}>;

export const StreamingResponsePart = <RespExtkit extends RespExtkit.Any>(
  respExtkit: RespExtkit,
): Schema.TaggedStruct<
  "StreamingResponse",
  {
    readonly uuid: Schema.optional<typeof Uuid>;
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampString;
    readonly response: Schema.Codec<
      Response.StreamingResponse<RespExtkit["exts"]>,
      Response.StreamingResponseEncoded,
      Response.ResponseDecodingServices<RespExtkit["exts"]>,
      Response.ResponseEncodingServices<RespExtkit["exts"]>
    >;
  }
> => {
  const responseExts = respExtkit.exts;

  return Schema.TaggedStruct("StreamingResponse", {
    uuid: Schema.optional(Uuid),
    sessionId: Schema.Finite,
    timestamp: TimestampString,
    response: Response.StreamingResponse<RespExtkit["exts"]>(responseExts),
  }).annotate({ identifier: "StreamingResponsePart" }) satisfies Schema.Codec<
    StreamingResponsePart<RespExtkit>,
    StreamingResponsePartEncoded,
    Response.ResponseDecodingServices<RespExtkit["exts"]>,
    Response.ResponseEncodingServices<RespExtkit["exts"]>
  >;
};

export type StreamingSessionParts<Extkits extends Extkits.Any> =
  | Session.SessionParts<Extkits>
  | StreamingResponsePart<Extkits["response"]>;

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
  Schema.Union([
    Session.SessionParts(extkits),
    StreamingResponsePart<Extkits["response"]>(extkits.response),
  ]) satisfies Schema.Codec<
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
