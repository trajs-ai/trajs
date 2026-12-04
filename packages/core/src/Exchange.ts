import { DateTime, Schema } from "effect";

import * as Binary from "#/Binary.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import { UuidFromByte, TimestampInt } from "#/internal/schema.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";

export const Chunk = Binary.Struct({
  headCrc: Binary.Uint32,
  bodyCrc: Binary.Uint32,
  headLen: Binary.Uint32,
  bodyLen: Binary.Uint32,
  compression: Binary.Uint8,
  head: Binary.Bytes("headLen"),
  body: Binary.Bytes("bodyLen"),
  chain: Binary.Bytes(8),
});

export type Chunk = Schema.Schema.Type<typeof Chunk>;

export const ChunkCodec: Schema.Codec<Chunk, Uint8Array> = Binary.toCodec(Chunk);

export const ChunkEntry = Binary.Struct({
  len: Binary.Uint32,
  count: Binary.Uint32,
});

export type ChunkEntry = Schema.Schema.Type<typeof ChunkEntry>;

export const ChunkEntryCodec: Schema.Codec<ChunkEntry, Uint8Array> = Binary.toCodec(ChunkEntry);

export const Footer = Binary.Struct({
  crc: Binary.Uint32,
  chain: Binary.Bytes(8),
  chunkCount: Binary.Uint32,
  chunks: Binary.Array(ChunkEntry, "chunkCount"),
});

export type Footer = Schema.Schema.Type<typeof Footer>;

export const FooterCodec: Schema.Codec<Footer, Uint8Array> = Binary.toCodec(Footer);

export const Eof = Binary.Struct({
  footerLen: Binary.Uint32,
  magic: Binary.LiteralBytes(0x76, 0x89),
});

export type Eof = Schema.Schema.Type<typeof Eof>;

export const EofCodec: Schema.Codec<Eof, Uint8Array> = Binary.toCodec(Eof);

export const EofLen = 6;

export interface EventPartHead {
  readonly _tag: "Event";
  readonly uuid: string;
  readonly sessionId: string | undefined;
  readonly timestamp: DateTime.Utc;
  readonly startTimestamp: DateTime.Utc | undefined;
  readonly prompt: Prompt.Prompt | undefined;
  readonly patch: Prompt.Patch | undefined;
}

export interface EventPartHeadEncoded {
  readonly _tag: "Event";
  readonly uuid: Uint8Array;
  readonly sessionId: string | undefined;
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
  readonly prompt: Prompt.PromptEncoded | undefined;
  readonly patch: Prompt.PatchEncoded | undefined;
}

export const EventPartHead: Schema.Codec<EventPartHead, EventPartHeadEncoded> = Schema.Struct({
  _tag: Schema.tag("Event"),
  uuid: UuidFromByte,
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: TimestampInt,
  startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
  prompt: Schema.requiredKey(Schema.optional(Prompt.Prompt)),
  patch: Schema.requiredKey(Schema.optional(Prompt.Patch)),
});

export interface EventPartBody<Extkit extends EventExtkit.Any> {
  readonly event: EventExtkit.Events<Extkit>;
}

export interface EventPartBodyEncoded {
  readonly event: { _tag: string; data: unknown };
}

export const EventPartBody = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  EventPartBody<Extkit>,
  EventPartBodyEncoded,
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> =>
  // FIXME: `EventExtkit.Events` is a generic tagged union, so TypeScript cannot
  // prove its encoded side narrows to the broad `{ _tag, data }` body shape.
  // SAFETY: every member of the tagged union encodes to `{ _tag, data }`, so the
  // cast only restates the encoded shape the codec already produces.
  Schema.Struct({
    event: EventExtkit.Events(eventExtkit),
  }) as Schema.Codec<
    EventPartBody<Extkit>,
    EventPartBodyEncoded,
    EventExtkit.DecodingServices<Extkit>,
    EventExtkit.EncodingServices<Extkit>
  >;

export const EventPart = <Extkit extends EventExtkit.Any>({
  eventExtkit: _eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  Session.EventPart<Extkit>,
  EventPartHeadEncoded & EventPartBodyEncoded,
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> => {
  throw new Error("Not implemented");
};

export interface MetricPartHeadEncoded {
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
  readonly uuid: Uint8Array;
}

export interface MetricPartBodyEncoded {
  readonly metric: { _tag: string; data: unknown };
}

export interface ResponsePartHeadEncoded {
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
  readonly sessionId: string;
  readonly uuid: Uint8Array;
  readonly model: string | undefined;
}

export interface ResponsePartBodyEncoded {
  readonly response: Response.PartEncoded;
}

export interface SessionPartHeadEncoded {
  _tag: "Session";
  uuid: Uint8Array;
}
