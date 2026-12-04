import { BytesLayout } from "@trajs/bytes";
import { DateTime, Schema, SchemaGetter } from "effect";

import * as EventExtkit from "#/EventExtkit.ts";
import { UuidFromByte, TimestampInt } from "#/internal/schema.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";

export const Chunk = BytesLayout.Struct({
  headCrc: BytesLayout.Uint32,
  bodyCrc: BytesLayout.Uint32,
  headLen: BytesLayout.Uint32,
  bodyLen: BytesLayout.Uint32,
  compression: BytesLayout.Uint8,
  head: BytesLayout.Bytes("headLen"),
  body: BytesLayout.Bytes("bodyLen"),
  chain: BytesLayout.Bytes(8),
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
  chain: BytesLayout.Bytes(8),
  chunkCount: BytesLayout.Uint32,
  chunks: BytesLayout.Array(ChunkEntry, "chunkCount"),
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

export const EventPartHead = Schema.Struct({
  _tag: Schema.tag("Event"),
  uuid: UuidFromByte,
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: TimestampInt,
  startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
  prompt: Schema.requiredKey(Schema.optional(Prompt.Prompt)),
  patch: Schema.requiredKey(Schema.optional(Prompt.Patch)),
}) satisfies Schema.Codec<EventPartHead, EventPartHeadEncoded>;

export interface EventPartBodyEncoded {
  readonly _tag: string;
  readonly data: unknown;
}

export const EventPartBody = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  EventExtkit.Events<Extkit>,
  EventPartBodyEncoded,
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> =>
  // SAFETY: an encoded event is a `{ _tag, data }` body plus the prompt delta,
  // and `EventPart` keeps that delta in the head, so the body's wire form is
  // exactly `EventPartBodyEncoded`. TypeScript leaves the union's `Encoded`
  // unresolved while the kit is generic, so it cannot relate the two.
  EventExtkit.Events(eventExtkit) as Schema.Codec<
    EventExtkit.Events<Extkit>,
    EventPartBodyEncoded,
    EventExtkit.DecodingServices<Extkit>,
    EventExtkit.EncodingServices<Extkit>
  >;

export const EventPart = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  Session.EventPart<Extkit>,
  EventPartHeadEncoded & { readonly event: EventPartBodyEncoded },
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> => {
  // The body holds only extension data, so the event's prompt delta travels in
  // the head and moves back into the event on decode.
  const wire = Schema.Struct({
    ...EventPartHead.fields,
    event: EventPartBody({ eventExtkit }),
  });

  const target = Schema.toType(Session.EventPart({ eventExtkit }));

  return wire.pipe(
    Schema.decodeTo(target, {
      decode: SchemaGetter.transform(
        ({ _tag, uuid, sessionId, timestamp, startTimestamp, prompt, patch, event }) => ({
          _tag,
          uuid,
          sessionId,
          timestamp,
          startTimestamp,
          event: { ...event, prompt, patch },
        }),
      ),
      encode: SchemaGetter.transform(
        ({ _tag, uuid, sessionId, timestamp, startTimestamp, event }) => ({
          _tag,
          uuid,
          sessionId,
          timestamp,
          startTimestamp,
          prompt: event.prompt,
          patch: event.patch,
          event: { ...event, prompt: undefined, patch: undefined },
        }),
      ),
    }),
  );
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
