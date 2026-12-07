/**
 * Encoding of parts for the exchange file.
 *
 * Every part is split into a meta, a head, and a body.
 * The meta holds the fields that identify the part, such as its tag, ids, and timestamps.
 * The head holds the payload fields that need no external schema.
 * The body holds the payload fields that need the schema of an extkit.
 *
 * @stability stable
 */
import { BytesLayout } from "@trajs/bytes";
import { Schema, SchemaGetter } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import type * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { TimestampInt, UuidFromByte } from "#/internal/schema.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import * as Trajectory from "#/Trajectory.ts";

/**
 * Schema for the encoded meta of {@link EventPart}.
 *
 * @stability stable
 * @category schemas
 */
export const EventPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Event"),
  uuid: Schema.toEncoded(UuidFromByte),
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

/**
 * The meta of {@link EventPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type EventPartMetaEncoded = Schema.Schema.Type<typeof EventPartMetaEncoded>;

/**
 * Schema for the encoded head of {@link EventPart}.
 *
 * @stability stable
 * @category schemas
 */
export const EventPartHeadEncoded = Schema.Struct({
  prompt: Schema.toEncoded(Event.EventPrompt).pipe(Schema.optional, Schema.requiredKey),
  patch: Schema.toEncoded(Prompt.Patch).pipe(Schema.optional, Schema.requiredKey),
});

/**
 * The head of {@link EventPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type EventPartHeadEncoded = Schema.Schema.Type<typeof EventPartHeadEncoded>;

/**
 * Schema for the encoded body of {@link EventPart}.
 *
 * @stability stable
 * @category schemas
 */
export const EventPartBodyEncoded = Schema.Struct({
  event: Schema.Struct({ _tag: Schema.String, data: Schema.Unknown }),
});

/**
 * The body of {@link EventPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type EventPartBodyEncoded = Schema.Schema.Type<typeof EventPartBodyEncoded>;

/**
 * Schema for {@link Session.EventPart} as it appears on the wire.
 *
 * @stability stable
 * @category schemas
 */
export const EventPart = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  Session.EventPart<Extkit>,
  EventPartMetaEncoded & EventPartHeadEncoded & EventPartBodyEncoded,
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> => {
  const wire = Schema.Struct({
    _tag: Schema.tag("Event"),
    uuid: UuidFromByte,
    sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
    timestamp: TimestampInt,
    startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
    prompt: Schema.requiredKey(Schema.optional(Event.EventPrompt)),
    patch: Schema.requiredKey(Schema.optional(Prompt.Patch)),
    event: EventExtkit.Events(eventExtkit),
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

/**
 * Schema for the encoded meta of {@link MetricPart}.
 *
 * @stability stable
 * @category schemas
 */
export const MetricPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Metric"),
  uuid: Schema.toEncoded(UuidFromByte),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

/**
 * The meta of {@link MetricPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type MetricPartMetaEncoded = Schema.Schema.Type<typeof MetricPartMetaEncoded>;

/**
 * Schema for the encoded head of {@link MetricPart}.
 *
 * @stability stable
 * @category schemas
 */
export const MetricPartHeadEncoded = Schema.Struct({
  attach: Schema.NonEmptyArray(Schema.String).pipe(Schema.optional, Schema.requiredKey),
});

/**
 * The head of {@link MetricPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type MetricPartHeadEncoded = Schema.Schema.Type<typeof MetricPartHeadEncoded>;

/**
 * Schema for the encoded body of {@link MetricPart}.
 *
 * @stability stable
 * @category schemas
 */
export const MetricPartBodyEncoded = Schema.Struct({
  metric: Schema.Struct({ _tag: Schema.String, data: Schema.Unknown }),
});

/**
 * The body of {@link MetricPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type MetricPartBodyEncoded = Schema.Schema.Type<typeof MetricPartBodyEncoded>;

/**
 * Schema for {@link Session.MetricPart} as it appears on the wire.
 *
 * @stability stable
 * @category schemas
 */
export const MetricPart = <Extkit extends MetricExtkit.Any>({
  metricExtkit,
}: {
  metricExtkit: Extkit;
}): Schema.Codec<
  Session.MetricPart<Extkit>,
  MetricPartMetaEncoded & MetricPartHeadEncoded & MetricPartBodyEncoded,
  MetricExtkit.DecodingServices<Extkit>,
  MetricExtkit.EncodingServices<Extkit>
> => {
  const wire = Schema.Struct({
    _tag: Schema.tag("Metric"),
    uuid: UuidFromByte,
    timestamp: TimestampInt,
    startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
    attach: Schema.NonEmptyArray(Schema.String).pipe(Schema.optional, Schema.requiredKey),
    metric: MetricExtkit.Metrics(metricExtkit),
  });

  const target = Schema.toType(Session.MetricPart({ metricExtkit }));

  return wire.pipe(
    Schema.decodeTo(target, {
      decode: SchemaGetter.transform(
        ({ _tag, uuid, timestamp, startTimestamp, attach, metric }) => ({
          _tag,
          uuid,
          timestamp,
          startTimestamp,
          metric: { ...metric, attach },
        }),
      ),
      encode: SchemaGetter.transform(({ _tag, uuid, timestamp, startTimestamp, metric }) => ({
        _tag,
        uuid,
        timestamp,
        startTimestamp,
        attach: metric.attach,
        metric: { ...metric, attach: undefined },
      })),
    }),
  );
};

/**
 * Schema for the encoded meta of {@link ResponsePart}.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Response"),
  uuid: Schema.toEncoded(UuidFromByte),
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

/**
 * The meta of {@link ResponsePart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type ResponsePartMetaEncoded = Schema.Schema.Type<typeof ResponsePartMetaEncoded>;

/**
 * Schema for the encoded head of {@link ResponsePart}.
 *
 * Every field of a response part needs an external schema, so the head is empty.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePartHeadEncoded = Schema.Struct({});

/**
 * The head of {@link ResponsePart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type ResponsePartHeadEncoded = Schema.Schema.Type<typeof ResponsePartHeadEncoded>;

/**
 * Schema for the encoded body of {@link ResponsePart}.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePartBodyEncoded = Schema.Struct({
  response: Schema.toEncoded(Response.Part()),
  extra: Schema.Record(Schema.String, Schema.Unknown),
});

/**
 * The body of {@link ResponsePart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type ResponsePartBodyEncoded = Schema.Schema.Type<typeof ResponsePartBodyEncoded>;

/**
 * Schema for {@link Session.ResponsePart} as it appears on the wire, with plugin fields in its body.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePart = <T extends Toolkit.Any, K extends ExtraExtkit.Any>(kits: {
  toolkit: T;
  extraExtkit: K;
}): Schema.Codec<
  Session.ResponsePart<T, K>,
  ResponsePartMetaEncoded & ResponsePartHeadEncoded & ResponsePartBodyEncoded,
  ReturnType<typeof Session.ResponsePart<T, K>>["DecodingServices"],
  ReturnType<typeof Session.ResponsePart<T, K>>["EncodingServices"]
> =>
  Schema.Struct({
    _tag: Schema.tag("Response"),
    uuid: UuidFromByte,
    sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
    timestamp: TimestampInt,
    startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
    response: Response.Response<T>({ toolkit: kits.toolkit }),
    ...Extra.partFields<K, "response">(kits.extraExtkit, "response"),
  });

const SessionIdentity = Schema.Union([
  Trajectory.MainSession,
  Trajectory.SubSession,
  Trajectory.ResumeSession,
]).mapMembers((members) =>
  members.map((member) => member.mapFields(({ toolkit: _toolkit, ...identity }) => identity)),
);

/**
 * Schema for the encoded meta of {@link SessionPart}.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Session"),
  uuid: Schema.toEncoded(UuidFromByte),
  session: Schema.toEncoded(SessionIdentity),
});

/**
 * The meta of {@link SessionPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type SessionPartMetaEncoded = Schema.Schema.Type<typeof SessionPartMetaEncoded>;

/**
 * Schema for the encoded head of {@link SessionPart}.
 *
 * The toolkit is payload that needs no external schema, so the head holds it.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPartHeadEncoded = Schema.Struct({
  toolkit: Schema.toEncoded(Toolkit.ToolkitRepresentationPatch),
});

/**
 * The head of {@link SessionPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type SessionPartHeadEncoded = Schema.Schema.Type<typeof SessionPartHeadEncoded>;

/**
 * Schema for the encoded body of {@link SessionPart}.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPartBodyEncoded = Schema.Struct({
  extra: Schema.Record(Schema.String, Schema.Unknown),
});

/**
 * The body of {@link SessionPart} as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type SessionPartBodyEncoded = Schema.Schema.Type<typeof SessionPartBodyEncoded>;

/**
 * Schema for {@link Trajectory.SessionPart} as it appears on the wire, with the toolkit in its head and plugin fields in its body.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPart = <K extends ExtraExtkit.Any>(
  extraExtkit: K,
): Schema.Codec<
  Trajectory.SessionPart<K>,
  SessionPartMetaEncoded & SessionPartHeadEncoded & SessionPartBodyEncoded,
  ReturnType<typeof Trajectory.SessionPart<K>>["DecodingServices"],
  ReturnType<typeof Trajectory.SessionPart<K>>["EncodingServices"]
> => {
  const wire = Schema.Struct({
    _tag: Schema.tag("Session"),
    uuid: UuidFromByte,
    session: SessionIdentity,
    toolkit: Toolkit.ToolkitRepresentationPatch,
    ...Extra.partFields<K, "session">(extraExtkit, "session"),
  });

  const target = Schema.toType(Trajectory.SessionPart(extraExtkit));

  return wire.pipe(
    Schema.decodeTo(target, {
      decode: SchemaGetter.transform(({ _tag, uuid, session, toolkit, ...extra }) => ({
        _tag,
        uuid,
        session: { ...session, toolkit },
        ...extra,
      })),
      encode: SchemaGetter.transform(({ _tag, uuid, session, ...extra }) => {
        const { toolkit, ...identity } = session;

        return { _tag, uuid, session: identity, toolkit, ...extra };
      }),
    }),
  );
};

/**
 * Schema for the encoded meta of any part.
 *
 * **When to use**
 *
 * Use to read the `_tag` of a chunk whose part is not known yet.
 *
 * @stability stable
 * @category schemas
 */
export const PartMeta = Schema.Union([
  EventPartMetaEncoded,
  MetricPartMetaEncoded,
  ResponsePartMetaEncoded,
  SessionPartMetaEncoded,
]);

/**
 * The meta of any part as it appears on the wire.
 *
 * @stability stable
 * @category models
 */
export type PartMeta = Schema.Schema.Type<typeof PartMeta>;

export const Chunk = BytesLayout.Struct({
  crc: BytesLayout.Uint32,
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
  metas: BytesLayout.SchemaField(Schema.Array(PartMeta)),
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
