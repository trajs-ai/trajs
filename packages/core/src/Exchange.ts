import { type Bytes, BytesLayout } from "@trajs/bytes";
import { Digest } from "@trajs/utils";
import { type ByteSize, Data, Schema, Struct, type Stream } from "effect";
import type * as CryptoError from "effect/crypto/CryptoError";

import * as Extkits from "#/Extkits.ts";
import * as internal from "#/internal/exchange.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import type * as TrajectoryFile from "#/TrajectoryFile.ts";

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
  attach?: readonly [Uint8Array, ...Array<Uint8Array>];
  metric: Readonly<{ _tag: string }>;
}>;

// A body states its extension only inside that extension's schema, which a
// reader without it cannot read. The footer states the tag instead, and a
// reader rebuilds the member from that tag.
export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: UuidFromByte,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
  metric: Schema.Struct({ _tag: Schema.String }),
}) satisfies Schema.Codec<
  Session.MetricPartMeta & { readonly metric: Readonly<{ readonly _tag: string }> },
  MetricPartMetaEncoded
>;

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
  event: Readonly<{ _tag: string }>;
}>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: UuidFromByte,
  sessionId: Schema.Finite,
  timestamp: TimestampInt,
  startTimestamp: Schema.optional(TimestampInt),
  event: Schema.Struct({ _tag: Schema.String }),
}) satisfies Schema.Codec<
  Session.EventPartMeta & { readonly event: Readonly<{ readonly _tag: string }> },
  EventPartMetaEncoded
>;

export type MainSessionMetaEncoded = Readonly<{
  _tag: "main";
  id: typeof Trajectory.mainSessionId;
}>;

export const MainSessionMeta: Schema.Codec<Trajectory.MainSessionMeta, MainSessionMetaEncoded> =
  Schema.TaggedStruct("main", {
    id: Schema.Literal(Trajectory.mainSessionId),
  });

export type SubSessionMetaEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
}>;

export const SubSessionMeta: Schema.Codec<Trajectory.SubSessionMeta, SubSessionMetaEncoded> =
  Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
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

export const PartBody = <Extkits extends Extkits.Any>({
  toolkit,
  eventExtkit,
  metricExtkit,
  extraExtkit,
}: Extkits) =>
  Schema.Union([
    Session.ResponsePartBody({ toolkit, extraExtkit }),
    Session.MetricPartBody({ metricExtkit }),
    Session.EventPartBody({ eventExtkit }),
    Trajectory.SessionPartBody(extraExtkit),
  ]);

export type PartBody<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof PartBody<Extkits>>
>;

export type PartBodyEncoded = Schema.Codec.Encoded<PartBody<Extkits.Any>>;

export const ResponsePart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>,
  ResponsePartMetaEncoded & Session.ResponsePartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...Session.ResponsePartBody<Extkits["toolkit"], Extkits["extraExtkit"]>({
      toolkit: extkits.toolkit,
      extraExtkit: extkits.extraExtkit,
    }).fields,
  });

export const MetricPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.MetricPart<Extkits["metricExtkit"]>,
  Omit<MetricPartMetaEncoded, "metric"> & Session.MetricPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    // A part states the member's tag in its body, so the footer's member stays out.
    ...Struct.omit(MetricPartMeta.fields, ["metric"]),
    ...Session.MetricPartBody<Extkits["metricExtkit"]>({ metricExtkit: extkits.metricExtkit })
      .fields,
  });

export const EventPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Session.EventPart<Extkits["eventExtkit"]>,
  Omit<EventPartMetaEncoded, "event"> & Session.EventPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    // A part states the member's tag in its body, so the footer's member stays out.
    ...Struct.omit(EventPartMeta.fields, ["event"]),
    ...Session.EventPartBody<Extkits["eventExtkit"]>({ eventExtkit: extkits.eventExtkit }).fields,
  });

export const SessionPart = <Extkits extends Extkits.Any>(
  extkits: Extkits,
): Schema.Codec<
  Trajectory.SessionPart<Extkits["extraExtkit"]>,
  SessionPartMetaEncoded & Trajectory.SessionPartBodyEncoded,
  Extkits.DecodingServices<Extkits>,
  Extkits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...Trajectory.SessionPartBody<Extkits["extraExtkit"]>(extkits.extraExtkit).fields,
  });

// A chunk and a footer state a digest at one width, so the format fixes the
// width to the algorithm it is read with.
// TODO: read the width from the format, once the format states the digest
// algorithm, so that an algorithm of another width can be written.
export const DigestLen = Digest.md5.outputLength;

export const Chunk = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  len: BytesLayout.Uint32,
  partBodies: BytesLayout.Bytes("len"),
  compression: BytesLayout.Uint8,
  digest: BytesLayout.Bytes(DigestLen),
});

export type Chunk = Schema.Schema.Type<typeof Chunk>;

export const ChunkCodec: Schema.Codec<Chunk, Uint8Array> = BytesLayout.toCodec(Chunk);

export const ChunkEntry = BytesLayout.Struct({
  len: BytesLayout.Uint32,
  count: BytesLayout.Uint32,
});

export type ChunkEntry = Schema.Schema.Type<typeof ChunkEntry>;

export const ChunkEntryCodec: Schema.Codec<ChunkEntry, Uint8Array> =
  BytesLayout.toCodec(ChunkEntry);

export const Footer = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
  chunkCount: BytesLayout.Uint32,
  chunks: BytesLayout.Array(ChunkEntry, "chunkCount"),
  metas: BytesLayout.SchemaField(PartMetaArray),
  digest: BytesLayout.Bytes(DigestLen),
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
  chunkSize?: ByteSize.ByteSize;
  digestAlgorithm?: Digest.Algorithm;
}

export const encode: <Extkits extends Extkits.Any>(
  extkits: Extkits,
) => <E, R>(
  stream: Trajectory.TrajectoryStream<Extkits, E, R>,
  options?: EncodeOptions,
) => Stream.Stream<
  Chunk,
  TrajectoryError | E | End | CryptoError.CryptoError | Schema.SchemaError,
  R | Extkits.EncodingServices<Extkits> | Digest.Digest
> = internal.makeEncoder({ PartMeta, FooterCodec, DigestLen, End }, eofMagic);

export interface DecodeOptions {
  chunkCacheCapacity?: number;
  digestAlgorithm?: Digest.Algorithm;
}

export const decode: <Extkits extends Extkits.Any>(
  extkits: Extkits,
) => <E, R>(
  bytes: Bytes.Bytes<E, R>,
  options?: DecodeOptions,
) => TrajectoryFile.TrajectoryFile<
  Extkits,
  E | CryptoError.CryptoError | Schema.SchemaError,
  R | Extkits.DecodingServices<Extkits> | Digest.Digest
> = internal.makeDecoder({ EofCodec, EofLen, FooterCodec, ChunkCodec, DigestLen });
