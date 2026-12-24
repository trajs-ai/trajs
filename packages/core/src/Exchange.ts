import { type Bytes, BytesLayout } from "@trajs/bytes";
import { Compress, Digest } from "@trajs/utils";
import { Data, Effect, Schema, type Stream } from "effect";
import type * as CryptoError from "effect/crypto/CryptoError";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/exchange.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export type ResponsePartMetaEncoded = Readonly<{
  _tag: "Response";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const ResponsePartMeta: Schema.TaggedStruct<
  "Response",
  {
    readonly uuid: typeof UuidFromByte;
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampInt;
    readonly startTimestamp: Schema.optional<typeof TimestampInt>;
  }
> = Schema.TaggedStruct("Response", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
}).annotate({ identifier: "ResponsePartMeta" }) satisfies Schema.Codec<
  Session.ResponsePartMeta,
  ResponsePartMetaEncoded
>;

export type MetricPartMetaEncoded = Readonly<{
  _tag: "Metric";
  uuid: Uint8Array;
  timestamp: number;
  startTimestamp?: number;
  extTag: string;
  attach?: readonly [Uint8Array, ...Array<Uint8Array>];
}>;

export const MetricPartMeta: Schema.TaggedStruct<
  "Metric",
  {
    readonly uuid: typeof UuidFromByte;
    readonly timestamp: typeof TimestampInt;
    readonly startTimestamp: Schema.optional<typeof TimestampInt>;
    readonly extTag: Schema.String;
    readonly attach: Schema.optional<Schema.NonEmptyArray<typeof UuidFromByte>>;
  }
> = Schema.TaggedStruct("Metric", {
  uuid: UuidFromByte,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  extTag: Schema.String,
  attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
}).annotate({ identifier: "MetricPartMeta" }) satisfies Schema.Codec<
  Session.MetricPartMeta,
  MetricPartMetaEncoded
>;

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
  extTag: string;
}>;

export const EventPartMeta: Schema.TaggedStruct<
  "Event",
  {
    readonly uuid: typeof UuidFromByte;
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampInt;
    readonly startTimestamp: Schema.optional<typeof TimestampInt>;
    readonly extTag: Schema.String;
  }
> = Schema.TaggedStruct("Event", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  extTag: Schema.String,
}).annotate({ identifier: "EventPartMeta" }) satisfies Schema.Codec<
  Session.EventPartMeta,
  EventPartMetaEncoded
>;

const SessionMetaFields = {
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
};

type MainSessionMetaEncoded = Readonly<{
  _tag: "main";
  id: typeof SessionExtension.mainSessionId;
  name?: string;
  description?: string;
}>;

const MainSessionMeta: Schema.TaggedStruct<
  "main",
  {
    readonly id: Schema.Literal<typeof SessionExtension.mainSessionId>;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("main", {
  id: Schema.Literal(SessionExtension.mainSessionId),
  ...SessionMetaFields,
}).annotate({ identifier: "MainSessionMeta" }) satisfies Schema.Codec<
  SessionExtension.MainSessionMeta,
  MainSessionMetaEncoded
>;

type SubSessionMetaEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
  name?: string;
  description?: string;
}>;

const SubSessionMeta: Schema.TaggedStruct<
  "sub",
  {
    readonly id: Schema.Finite;
    readonly fork: typeof UuidFromByte;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  ...SessionMetaFields,
}).annotate({ identifier: "SubSessionMeta" }) satisfies Schema.Codec<
  SessionExtension.SubSessionMeta,
  SubSessionMetaEncoded
>;

type ResumeSessionMetaEncoded = Readonly<{
  _tag: "resume";
  id: number;
  name?: string;
  description?: string;
}>;

const ResumeSessionMeta: Schema.TaggedStruct<
  "resume",
  {
    readonly id: Schema.Finite;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
  ...SessionMetaFields,
}).annotate({ identifier: "ResumeSessionMeta" }) satisfies Schema.Codec<
  SessionExtension.ResumeSessionMeta,
  ResumeSessionMetaEncoded
>;

type SessionMetaEncoded = MainSessionMetaEncoded | SubSessionMetaEncoded | ResumeSessionMetaEncoded;

const SessionMeta: Schema.Union<
  readonly [typeof MainSessionMeta, typeof SubSessionMeta, typeof ResumeSessionMeta]
> = Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]).annotate({
  identifier: "SessionMeta",
}) satisfies Schema.Codec<SessionExtension.SessionMeta, SessionMetaEncoded>;

export type SessionPartMetaEncoded = Readonly<{
  _tag: "Session";
  uuid: Uint8Array;
  session: SessionMetaEncoded;
}>;

export const SessionPartMeta: Schema.TaggedStruct<
  "Session",
  {
    readonly uuid: typeof UuidFromByte;
    readonly session: typeof SessionMeta;
  }
> = Schema.TaggedStruct("Session", {
  uuid: UuidFromByte,
  session: SessionMeta,
}).annotate({ identifier: "SessionPartMeta" }) satisfies Schema.Codec<
  Trajectory.SessionPartMeta,
  SessionPartMetaEncoded
>;

export type PartMeta =
  | Session.ResponsePartMeta
  | Session.MetricPartMeta
  | Session.EventPartMeta
  | Trajectory.SessionPartMeta;

export type PartMetaEncoded =
  | ResponsePartMetaEncoded
  | MetricPartMetaEncoded
  | EventPartMetaEncoded
  | SessionPartMetaEncoded;

export const PartMeta: Schema.Union<
  readonly [
    typeof ResponsePartMeta,
    typeof MetricPartMeta,
    typeof EventPartMeta,
    typeof SessionPartMeta,
  ]
> = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta, SessionPartMeta]).annotate({
  identifier: "PartMeta",
}) satisfies Schema.Codec<PartMeta, PartMetaEncoded>;

export type PartMetaArray = ReadonlyArray<PartMeta>;

export type PartMetaArrayEncoded = ReadonlyArray<PartMetaEncoded>;

export const PartMetaArray: Schema.$Array<typeof PartMeta> = Schema.Array(PartMeta).annotate({
  identifier: "PartMetaArray",
}) satisfies Schema.Codec<PartMetaArray, PartMetaArrayEncoded>;

export type PartBody<Extkits extends ExtensionKits.Any> =
  | Session.ResponsePartBody<Extkits["tool"], Extkits["response"]>
  | Session.MetricPartBody<Extkits["metric"]>
  | Session.EventPartBody<Extkits["event"]>
  | Trajectory.SessionPartBody<Extkits["session"]>;

export type PartBodyEncoded =
  | Session.ResponsePartBodyEncoded
  | Session.MetricPartBodyEncoded
  | Session.EventPartBodyEncoded
  | Trajectory.SessionPartBodyEncoded;

export const PartBody = <Extkits extends ExtensionKits.Any>({
  tool,
  response,
  metric,
  event,
  session,
}: Extkits): Schema.Union<
  readonly [
    ReturnType<typeof Session.ResponsePartBody<Extkits["tool"], Extkits["response"]>>,
    ReturnType<typeof Session.MetricPartBody<Extkits["metric"]>>,
    ReturnType<typeof Session.EventPartBody<Extkits["event"]>>,
    ReturnType<typeof Trajectory.SessionPartBody<Extkits["session"]>>,
  ]
> =>
  Schema.Union([
    Session.ResponsePartBody<Extkits["tool"], Extkits["response"]>({ tool, response }),
    Session.MetricPartBody<Extkits["metric"]>({ metric }),
    Session.EventPartBody<Extkits["event"]>({ event }),
    Trajectory.SessionPartBody<Extkits["session"]>({ session }),
  ]).annotate({ identifier: "PartBody" }) satisfies Schema.Codec<
    PartBody<Extkits>,
    PartBodyEncoded,
    ExtensionKits.DecodingServices<Extkits>,
    ExtensionKits.EncodingServices<Extkits>
  >;

type ResponsePartFields<Extkits extends ExtensionKits.Any> = typeof ResponsePartMeta.fields &
  ReturnType<typeof Session.ResponsePartBody<Extkits["tool"], Extkits["response"]>>["fields"];

export const ResponsePart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Struct<ResponsePartFields<Extkits>> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...Session.ResponsePartBody<Extkits["tool"], Extkits["response"]>({
      tool: extkits.tool,
      response: extkits.response,
    }).fields,
  }).annotate({ identifier: "ResponsePart" }) satisfies Schema.Codec<
    Session.ResponsePart<Extkits["tool"], Extkits["response"]>,
    ResponsePartMetaEncoded & Session.ResponsePartBodyEncoded,
    ExtensionKits.DecodingServices<Extkits>,
    ExtensionKits.EncodingServices<Extkits>
  >;

type MetricPartFields<Extkits extends ExtensionKits.Any> = typeof MetricPartMeta.fields &
  ReturnType<typeof Session.MetricPartBody<Extkits["metric"]>>["fields"];

export const MetricPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Struct<MetricPartFields<Extkits>> =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...Session.MetricPartBody({ metric: extkits.metric }).fields,
  }).annotate({ identifier: "MetricPart" }) satisfies Schema.Codec<
    Session.MetricPart<Extkits["metric"]>,
    MetricPartMetaEncoded & Session.MetricPartBodyEncoded,
    ExtensionKits.DecodingServices<Extkits>,
    ExtensionKits.EncodingServices<Extkits>
  >;

type EventPartFields<Extkits extends ExtensionKits.Any> = typeof EventPartMeta.fields &
  ReturnType<typeof Session.EventPartBody<Extkits["event"]>>["fields"];

export const EventPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Struct<EventPartFields<Extkits>> =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...Session.EventPartBody({ event: extkits.event }).fields,
  }).annotate({ identifier: "EventPart" }) satisfies Schema.Codec<
    Session.EventPart<Extkits["event"]>,
    EventPartMetaEncoded & Session.EventPartBodyEncoded,
    ExtensionKits.DecodingServices<Extkits>,
    ExtensionKits.EncodingServices<Extkits>
  >;

type SessionPartFields<Extkits extends ExtensionKits.Any> = Omit<
  typeof SessionPartMeta.fields,
  "session"
> & {
  readonly session: Schema.Codec<
    SessionExtension.Session<Extkits["session"]>,
    SessionExtension.SessionEncoded,
    SessionExtension.SessionDecodingServices<Extkits["session"]>,
    SessionExtension.SessionEncodingServices<Extkits["session"]>
  >;
};

export const SessionPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Struct<SessionPartFields<Extkits>> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    session: SessionExtension.Session<Extkits["session"]>(extkits.session),
  }).annotate({ identifier: "SessionPart" }) satisfies Schema.Codec<
    Trajectory.SessionPart<Extkits["session"]>,
    Readonly<{
      _tag: "Session";
      uuid: Uint8Array;
      session: SessionExtension.SessionEncoded;
    }>,
    ExtensionKits.DecodingServices<Extkits>,
    ExtensionKits.EncodingServices<Extkits>
  >;

export const CompressionAlgorithms: ReadonlyArray<Compress.Codec> = [
  Compress.none,
  Compress.deflate,
  Compress.deflateRaw,
  Compress.gzip,
];

export const DigestAlgorithms: ReadonlyArray<Digest.Algorithm> = [
  Digest.md5,
  Digest.sha1,
  Digest.sha256,
  Digest.sha384,
  Digest.sha512,
];

export type Footer = Readonly<{
  crc: number;
  compressionAlgorithm: number;
  digestAlgorithm: number;
  digestLen: number;
  metas: PartMetaArray;
  digest: Uint8Array;
}>;

export type FooterEncoded = Readonly<{
  crc: number;
  compressionAlgorithm: number;
  digestAlgorithm: number;
  digestLen: number;
  metas: Uint8Array;
  digest: Uint8Array;
}>;

export const Footer: Schema.Struct<{
  readonly crc: Schema.Codec<number, number>;
  readonly compressionAlgorithm: Schema.Codec<number, number>;
  readonly digestAlgorithm: Schema.Codec<number, number>;
  readonly digestLen: Schema.Codec<number, number>;
  readonly metas: Schema.Codec<PartMetaArray, Uint8Array>;
  readonly digest: Schema.Codec<Uint8Array, Uint8Array>;
}> = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  compressionAlgorithm: BytesLayout.Uint8,
  digestAlgorithm: BytesLayout.Uint8,
  digestLen: BytesLayout.Uint8,
  metas: BytesLayout.SchemaField(PartMetaArray),
  digest: BytesLayout.Bytes("digestLen"),
}).annotate({ identifier: "Footer" }) satisfies Schema.Codec<Footer, FooterEncoded>;

export const FooterCodec: Schema.Codec<Footer, Uint8Array> = BytesLayout.toCodec(Footer);

const eofMagic = Uint8Array.of(0x76, 0x89);

export type Eof = Readonly<{
  footerLen: number;
  magic: Uint8Array;
}>;

export type EofEncoded = Eof;

export const Eof: Schema.Struct<{
  readonly footerLen: Schema.Codec<number, number>;
  readonly magic: Schema.Codec<Uint8Array, Uint8Array>;
}> = BytesLayout.Struct({
  footerLen: BytesLayout.Uint32,
  magic: BytesLayout.Literal(eofMagic),
}).annotate({ identifier: "Eof" }) satisfies Schema.Codec<Eof, EofEncoded>;

export const EofCodec: Schema.Codec<Eof, Uint8Array> = BytesLayout.toCodec(Eof);

export const EofLen = 6;

export class End extends Data.TaggedError("End")<{
  readonly footer: Footer;
  readonly eof: Eof;
}> {}

export interface EncodeOptions {
  compressionAlgorithm?: Compress.Algorithm;
  digestAlgorithm?: Digest.Algorithm;
}

export const encode: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => <E, R>(
  stream: Trajectory.Trajectory<Extkits, E, R>,
  options?: EncodeOptions,
) => Stream.Stream<
  Uint8Array,
  TrajectoryError | E | End | Compress.CompressError | CryptoError.CryptoError | Schema.SchemaError,
  R | ExtensionKits.EncodingServices<Extkits> | Compress.Compress | Digest.Digest
> = internal.makeEncoder(
  { PartMeta, FooterCodec, End, CompressionAlgorithms, DigestAlgorithms },
  eofMagic,
);

export type TrajectoryStreamDecoded<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> = Trajectory.Trajectory<Extkits, E, R> & Footer;

export const decode: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => <E, R>(
  bytes: Bytes.Bytes<E, R>,
) => Effect.Effect<
  TrajectoryStreamDecoded<
    Extkits,
    E | Compress.CompressError | CryptoError.CryptoError | Schema.SchemaError | TrajectoryError,
    R | ExtensionKits.DecodingServices<Extkits> | Compress.Compress | Digest.Digest
  >,
  E | Compress.CompressError | CryptoError.CryptoError | Schema.SchemaError,
  R | Compress.Compress | Digest.Digest
> = internal.makeDecoder({
  EofCodec,
  EofLen,
  FooterCodec,
  CompressionAlgorithms,
  DigestAlgorithms,
});
