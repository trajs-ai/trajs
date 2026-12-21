import { type Bytes, BytesLayout } from "@trajs/bytes";
import { Compress, Digest } from "@trajs/utils";
import { Data, Effect, Schema, type Stream } from "effect";
import type * as CryptoError from "effect/crypto/CryptoError";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/exchange.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";
import * as TrajectoryStream from "#/TrajectoryStream.ts";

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
}) satisfies Schema.Codec<SessionParts.ResponsePartMeta, ResponsePartMetaEncoded>;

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
}) satisfies Schema.Codec<SessionParts.MetricPartMeta, MetricPartMetaEncoded>;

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
}) satisfies Schema.Codec<SessionParts.EventPartMeta, EventPartMetaEncoded>;

export type SessionPartMetaEncoded = Readonly<{
  _tag: "Session";
  uuid: Uint8Array;
  session: TrajectoryParts.SessionPartMetaEncoded["session"];
}>;

export const SessionPartMeta = Schema.TaggedStruct("Session", {
  uuid: UuidFromByte,
  session: TrajectoryParts.SessionPartMeta.fields.session,
}) satisfies Schema.Codec<TrajectoryParts.SessionPartMeta, SessionPartMetaEncoded>;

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
  tool,
  event,
  metric,
  extra,
}: Extkits) =>
  Schema.Union([
    SessionParts.ResponsePartBody<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
      toolkit: ToolExtensionKit.toToolkit(tool),
      extra,
    }),
    SessionParts.MetricPartBody<Extkits["metric"]>({ metric }),
    SessionParts.EventPartBody<Extkits["event"]>({ event }),
    TrajectoryParts.SessionPartBody<Extkits["extra"]>(extra),
  ]);

export type PartBody<Extkits extends ExtensionKits.Any> = Schema.Schema.Type<
  ReturnType<typeof PartBody<Extkits>>
>;

export type PartBodyEncoded = Schema.Codec.Encoded<PartBody<ExtensionKits.Any>>;

export const ResponsePart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  SessionParts.ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>,
  ResponsePartMetaEncoded & SessionParts.ResponsePartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...SessionParts.ResponsePartBody<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
      toolkit: ToolExtensionKit.toToolkit(extkits.tool),
      extra: extkits.extra,
    }).fields,
  });

export const MetricPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  SessionParts.MetricPart<Extkits["metric"]>,
  MetricPartMetaEncoded & SessionParts.MetricPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...SessionParts.MetricPartBody<Extkits["metric"]>({ metric: extkits.metric }).fields,
  });

export const EventPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  SessionParts.EventPart<Extkits["event"]>,
  EventPartMetaEncoded & SessionParts.EventPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...SessionParts.EventPartBody<Extkits["event"]>({ event: extkits.event }).fields,
  });

export const SessionPart = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Schema.Codec<
  TrajectoryParts.SessionPart<Extkits["extra"]>,
  SessionPartMetaEncoded & TrajectoryParts.SessionPartBodyEncoded,
  ExtensionKits.DecodingServices<Extkits>,
  ExtensionKits.EncodingServices<Extkits>
> =>
  Schema.Struct({
    ...SessionPartMeta.fields,
    ...TrajectoryParts.SessionPartBody<Extkits["extra"]>(extkits.extra).fields,
  });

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
  stream: TrajectoryStream.TrajectoryStream<Extkits, E, R>,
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
> = TrajectoryStream.TrajectoryStream<Extkits, E, R> & Footer;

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
