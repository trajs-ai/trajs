// import { BytesLayout } from "@trajs/bytes";
// import { Schema, SchemaGetter } from "effect";
//
// import * as Event from "#/Event.ts";
// import * as EventExtkit from "#/EventExtkit.ts";
// import type * as ExtraExtkit from "#/ExtraExtkit.ts";
// import * as Extra from "#/internal/extra.ts";
// import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
// import * as MetricExtkit from "#/MetricExtkit.ts";
// import * as Prompt from "#/Prompt.ts";
// import * as Response from "#/Response.ts";
// import * as Session from "#/Session.ts";
// import * as Toolkit from "#/Toolkit.ts";
// import * as Trajectory from "#/Trajectory.ts";
//
// export const ResponsePartMeta = Schema.TaggedStruct("Response", {
//   uuid: UuidFromByte,
//   sessionId: Schema.optional(Schema.Finite),
//   timestamp: TimestampInt,
//   startTimestamp: Schema.optional(TimestampInt),
// });
//
// export type ResponsePartMeta = Schema.Schema.Type<typeof ResponsePartMeta>;
//
// export type ResponsePartMetaEncoded = Schema.Codec.Encoded<typeof ResponsePartMeta>;
//
// export const MetricPartMeta = Schema.TaggedStruct("Metric", {
//   uuid: UuidFromByte,
//   timestamp: TimestampInt,
//   startTimestamp: Schema.optional(TimestampInt),
//   attach: Schema.optional(Schema.NonEmptyArray(UuidFromByte)),
// });
//
// export type MetricPartMeta = Schema.Schema.Type<typeof MetricPartMeta>;
//
// export type MetricPartMetaEncoded = Schema.Codec.Encoded<typeof MetricPartMeta>;
//
// export const EventPartMeta = Schema.TaggedStruct("Event", {
//   uuid: UuidFromByte,
//   sessionId: Schema.optional(Schema.Finite),
//   timestamp: TimestampInt,
//   startTimestamp: Schema.optional(TimestampInt),
// });
//
// export type EventPartMeta = Schema.Schema.Type<typeof EventPartMeta>;
//
// export type EventPartMetaEncoded = Schema.Codec.Encoded<typeof EventPartMeta>;
//
// export const PartMeta = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]);
//
// export type PartMeta = Schema.Schema.Type<typeof PartMeta>;
//
// export const PartMetaArray = Schema.Array(PartMeta);
//
// export type PartMetaArray = Schema.Schema.Type<typeof PartMetaArray>;
//
// export const Chunk = BytesLayout.Struct({
//   crc: BytesLayout.Uint32,
//   headLen: BytesLayout.Uint32,
//   bodyLen: BytesLayout.Uint32,
//   compression: BytesLayout.Uint8,
//   head: BytesLayout.Bytes("headLen"),
//   body: BytesLayout.Bytes("bodyLen"),
//   chain: BytesLayout.Bytes(8),
// });
//
// export type Chunk = Schema.Schema.Type<typeof Chunk>;
//
// export const ChunkCodec: Schema.Codec<Chunk, Uint8Array> = BytesLayout.toCodec(Chunk);
//
// export const ChunkEntry = BytesLayout.Struct({
//   len: BytesLayout.Uint32,
//   count: BytesLayout.Uint32,
// });
//
// export type ChunkEntry = Schema.Schema.Type<typeof ChunkEntry>;
//
// export const ChunkEntryCodec: Schema.Codec<ChunkEntry, Uint8Array> =
//   BytesLayout.toCodec(ChunkEntry);
//
// export const Footer = BytesLayout.Struct({
//   crc: BytesLayout.Uint32,
//   chain: BytesLayout.Bytes(8),
//   chunkCount: BytesLayout.Uint32,
//   chunks: BytesLayout.Array(ChunkEntry, "chunkCount"),
//   metas: BytesLayout.SchemaField(PartMetaArray),
// });
//
// export type Footer = Schema.Schema.Type<typeof Footer>;
//
// export const FooterCodec: Schema.Codec<Footer, Uint8Array> = BytesLayout.toCodec(Footer);
//
// export const Eof = BytesLayout.Struct({
//   footerLen: BytesLayout.Uint32,
//   magic: BytesLayout.LiteralBytes(0x76, 0x89),
// });
//
// export type Eof = Schema.Schema.Type<typeof Eof>;
//
// export const EofCodec: Schema.Codec<Eof, Uint8Array> = BytesLayout.toCodec(Eof);
//
// export const EofLen = 6;
