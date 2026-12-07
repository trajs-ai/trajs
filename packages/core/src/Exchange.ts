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

export const EventPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Event"),
  uuid: Schema.toEncoded(UuidFromByte),
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

export type EventPartMetaEncoded = Schema.Schema.Type<typeof EventPartMetaEncoded>;

export const EventPartHeadEncoded = Schema.Struct({
  prompt: Schema.toEncoded(Event.EventPrompt).pipe(Schema.optional, Schema.requiredKey),
  patch: Schema.toEncoded(Prompt.Patch).pipe(Schema.optional, Schema.requiredKey),
});

export type EventPartHeadEncoded = Schema.Schema.Type<typeof EventPartHeadEncoded>;

export const EventPartBodyEncoded = Schema.Struct({
  event: Schema.Struct({ _tag: Schema.String, data: Schema.Unknown }),
});

export type EventPartBodyEncoded = Schema.Schema.Type<typeof EventPartBodyEncoded>;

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

export const MetricPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Metric"),
  uuid: Schema.toEncoded(UuidFromByte),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

export type MetricPartMetaEncoded = Schema.Schema.Type<typeof MetricPartMetaEncoded>;

export const MetricPartHeadEncoded = Schema.Struct({
  attach: Schema.NonEmptyArray(Schema.String).pipe(Schema.optional, Schema.requiredKey),
});

export type MetricPartHeadEncoded = Schema.Schema.Type<typeof MetricPartHeadEncoded>;

export const MetricPartBodyEncoded = Schema.Struct({
  metric: Schema.Struct({ _tag: Schema.String, data: Schema.Unknown }),
});

export type MetricPartBodyEncoded = Schema.Schema.Type<typeof MetricPartBodyEncoded>;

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

export const ResponsePartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Response"),
  uuid: Schema.toEncoded(UuidFromByte),
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: Schema.toEncoded(TimestampInt),
  startTimestamp: Schema.toEncoded(TimestampInt).pipe(Schema.optional, Schema.requiredKey),
});

export type ResponsePartMetaEncoded = Schema.Schema.Type<typeof ResponsePartMetaEncoded>;

export const ResponsePartHeadEncoded = Schema.Struct({});

export type ResponsePartHeadEncoded = Schema.Schema.Type<typeof ResponsePartHeadEncoded>;

export const ResponsePartBodyEncoded = Schema.Struct({
  response: Schema.toEncoded(Response.Part()),
  extra: Schema.Record(Schema.String, Schema.Unknown),
});

export type ResponsePartBodyEncoded = Schema.Schema.Type<typeof ResponsePartBodyEncoded>;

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

export const SessionPartMetaEncoded = Schema.Struct({
  _tag: Schema.tag("Session"),
  uuid: Schema.toEncoded(UuidFromByte),
  session: Schema.toEncoded(SessionIdentity),
});

export type SessionPartMetaEncoded = Schema.Schema.Type<typeof SessionPartMetaEncoded>;

export const SessionPartHeadEncoded = Schema.Struct({
  toolkit: Schema.toEncoded(Toolkit.ToolkitRepresentationPatch),
});

export type SessionPartHeadEncoded = Schema.Schema.Type<typeof SessionPartHeadEncoded>;

export const SessionPartBodyEncoded = Schema.Struct({
  extra: Schema.Record(Schema.String, Schema.Unknown),
});

export type SessionPartBodyEncoded = Schema.Schema.Type<typeof SessionPartBodyEncoded>;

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

export const PartMeta = Schema.Union([
  EventPartMetaEncoded,
  MetricPartMetaEncoded,
  ResponsePartMetaEncoded,
  SessionPartMetaEncoded,
]);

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
