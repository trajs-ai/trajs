import { BytesLayout } from "@trajs/bytes";
import { Schema } from "effect";

import * as Extkits from "#/Extkits.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

export type ResponsePartMetaEncoded = Readonly<{
  _tag: "Response";
  uuid: Uint8Array;
  sessionId: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const ResponsePartMeta: Schema.Codec<Session.ResponsePartMeta, ResponsePartMetaEncoded> =
  Schema.TaggedStruct("Response", {
    uuid: UuidFromByte,
    sessionId: Schema.Finite,
    timestamp: TimestampInt,
    startTimestamp: Schema.optional(TimestampInt),
  });

export type MetricPartMetaEncoded = Readonly<{
  _tag: "Metric";
  uuid: Uint8Array;
  timestamp: number;
  startTimestamp?: number;
  attach?: readonly [Uint8Array, ...Array<Uint8Array>];
}>;

export const MetricPartMeta: Schema.Codec<Session.MetricPartMeta, MetricPartMetaEncoded> =
  Schema.TaggedStruct("Metric", {
    uuid: UuidFromByte,
    timestamp: TimestampInt,
    startTimestamp: Schema.optional(TimestampInt),
    attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
  });

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: Uint8Array;
  sessionId?: number;
  timestamp: number;
  startTimestamp?: number;
}>;

export const EventPartMeta: Schema.Codec<Session.EventPartMeta, EventPartMetaEncoded> =
  Schema.TaggedStruct("Event", {
    uuid: UuidFromByte,
    sessionId: Schema.optional(Schema.Finite),
    timestamp: TimestampInt,
    startTimestamp: Schema.optional(TimestampInt),
  });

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

export const SessionPartMeta: Schema.Codec<Trajectory.SessionPartMeta, SessionPartMetaEncoded> =
  Schema.TaggedStruct("Session", {
    uuid: UuidFromByte,
    session: Schema.Union([MainSessionMeta, SubSessionMeta, ResumeSessionMeta]),
  });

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

export const DigestLen = 8;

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

export const Eof = BytesLayout.Struct({
  footerLen: BytesLayout.Uint32,
  magic: BytesLayout.LiteralBytes(0x76, 0x89),
});

export type Eof = Schema.Schema.Type<typeof Eof>;

export const EofCodec: Schema.Codec<Eof, Uint8Array> = BytesLayout.toCodec(Eof);

export const EofLen = 6;
