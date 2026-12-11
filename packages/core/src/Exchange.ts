import { type Bytes, BytesLayout } from "@trajs/bytes";
import { Compress, Digest } from "@trajs/utils";
import { Data, Effect, Schema, type Stream } from "effect";
import type * as CryptoError from "effect/crypto/CryptoError";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/exchange.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export type ResponsePartMetaEncoded = Readonly<{
  _tag: "Response";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const ResponsePartMeta = Schema.TaggedStruct("Response", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
}) satisfies Schema.Codec<Session.ResponsePartMeta, ResponsePartMetaEncoded>;

export type MetricPartMetaEncoded = Readonly<{
  _tag: "Metric";
  uuid: Uint8Array;
  timestamp: number;
  startTimestamp?: number;
  extTag: string;
  attach?: readonly [Uint8Array, ...Array<Uint8Array>];
}>;

export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: UuidFromByte,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  extTag: Schema.String,
  attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
}) satisfies Schema.Codec<Session.MetricPartMeta, MetricPartMetaEncoded>;

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
  extTag: string;
}>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  extTag: Schema.String,
}) satisfies Schema.Codec<Session.EventPartMeta, EventPartMetaEncoded>;

export type MainSessionMetaEncoded = Readonly<{
  _tag: "main";
  id: typeof Trajectory.mainSessionId;
  name?: string;
  description?: string;
}>;

export const MainSessionMeta: Schema.Codec<Trajectory.MainSessionMeta, MainSessionMetaEncoded> =
  Schema.TaggedStruct("main", {
    id: Schema.Literal(Trajectory.mainSessionId),
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
  });

export type SubSessionMetaEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
  name?: string;
  description?: string;
}>;

export const SubSessionMeta: Schema.Codec<Trajectory.SubSessionMeta, SubSessionMetaEncoded> =
  Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
  });

export type ResumeSessionMetaEncoded = Readonly<{
  _tag: "resume";
  resume: Uint8Array;
}>;

export const ResumeSessionMeta: Schema.Codec<
  Trajectory.ResumeSessionMeta,
  ResumeSessionMetaEncoded
> = Schema.TaggedStruct("resume", {
  resume: UuidFromByte,
});

export type SessionPartMetaEncoded = Readonly<{
  _tag: "Session";
  uuid: Uint8Array;
  session: MainSessionMetaEncoded | SubSessionMetaEncoded | ResumeSessionMetaEncoded;
}>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: UuidFromByte,
  session: Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]),
}) satisfies Schema.Codec<Trajectory.SessionPartMeta, SessionPartMetaEncoded>;

export const PartMeta = Schema.Union([
  ResponsePartMeta,
  MetricPartMeta,
  EventPartMeta,
  SessionPartMeta,
]);

export type PartMeta = Schema.Schema.Type<typeof PartMeta>;

export const PartMetaArray = Schema.Array(PartMeta);

export type PartMetaArray = Schema.Schema.Type<typeof PartMetaArray>;

export const PartBody = <Extkits extends ExtensionKits.Any>({
  toolkit,
  eventExtensionKit,
  metricExtensionKit,
  extraExtensionKit,
}: Extkits) =>
  Schema.Union([
    Session.ResponsePartBody({ toolkit, extraExtensionKit }),
    Session.MetricPartBody({ metricExtensionKit }),
    Session.EventPartBody({ eventExtensionKit }),
    Trajectory.SessionPartBody(extraExtensionKit),
  ]);

export type PartBody<Extkits extends ExtensionKits.Any> = Schema.Schema.Type<
  ReturnType<typeof PartBody<Extkits>>
>;

export type PartBodyEncoded = Schema.Codec.Encoded<PartBody<ExtensionKits.Any>>;

export const ResponsePart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtensionKit"]>,
  ResponsePartMetaEncoded & Session.ResponsePartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...Session.ResponsePartBody<Extkits["toolkit"], Extkits["extraExtensionKit"]>({
      toolkit: extkits.toolkit,
      extraExtensionKit: extkits.extraExtensionKit,
    }).fields,
  });

export const MetricPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.MetricPart<Extkits["metricExtensionKit"]>,
  MetricPartMetaEncoded & Session.MetricPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...Session.MetricPartBody<Extkits["metricExtensionKit"]>({
      metricExtensionKit: extkits.metricExtensionKit,
    }).fields,
  });

export const EventPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.EventPart<Extkits["eventExtensionKit"]>,
  EventPartMetaEncoded & Session.EventPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...Session.EventPartBody<Extkits["eventExtensionKit"]>({
      eventExtensionKit: extkits.eventExtensionKit,
    }).fields,
  });

export const SessionPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Trajectory.SessionPart<Extkits["extraExtensionKit"]>,
  SessionPartMetaEncoded & Trajectory.SessionPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...Trajectory.SessionPartBody<Extkits["extraExtensionKit"]>(extkits.extraExtensionKit).fields,
  });

// A footer states an algorithm by its index in a listed order, so an entry is
// appended, never inserted.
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

// The digest states its algorithm and its length, so a reader of another width
// reads the footer without a table of the sizes it may hold.
export const Footer = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  compressionAlgorithm: BytesLayout.Uint8,
  digestAlgorithm: BytesLayout.Uint8,
  digestLen: BytesLayout.Uint8,
  metas: BytesLayout.SchemaField(PartMetaArray),
  digest: BytesLayout.Bytes("digestLen"),
});

export type Footer = Schema.Schema.Type<typeof Footer>;

export const FooterCodec: Schema.Codec<Footer, Uint8Array> = BytesLayout.toCodec(Footer);

const eofMagic = Uint8Array.of(0x76, 0x89);

export const Eof = BytesLayout.Struct({
  footerLen: BytesLayout.Uint32,
  magic: BytesLayout.Literal(eofMagic),
});

export type Eof = Schema.Schema.Type<typeof Eof>;

export const EofCodec: Schema.Codec<Eof, Uint8Array> = BytesLayout.toCodec(Eof);

export const EofLen = 6;

// The stream ends by failing with this value, so a consumer catches it the way
// it catches any other stated error.
export class End extends Data.TaggedError("End")<{
  readonly footer: Footer;
  readonly eof: Eof;
}> {}

export interface EncodeOptions {
  // Omitting the algorithm stores the bodies as they are, and the footer states `none`.
  compressionAlgorithm?: Compress.Algorithm;
  digestAlgorithm?: Digest.Algorithm;
}

export const encode: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => <E, R>(
  stream: Trajectory.TrajectoryStream<Extkits, E, R>,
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
> = Trajectory.TrajectoryStream<Extkits, E, R> & Footer;

export const decode: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => <E, R>(
  bytes: Bytes.Bytes<E, R>,
) => Effect.Effect<
  TrajectoryStreamDecoded<
    Extkits,
    E | Compress.CompressError | CryptoError.CryptoError | Schema.SchemaError,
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
