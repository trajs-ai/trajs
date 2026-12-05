import { BytesLayout } from "@trajs/bytes";
import { DateTime, Schema, SchemaGetter } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import type * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { UuidFromByte, TimestampInt } from "#/internal/schema.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";
import type * as Toolkit from "#/Toolkit.ts";
import * as Trajectory from "#/Trajectory.ts";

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
  readonly prompt: Event.EventPrompt | undefined;
  readonly patch: Prompt.Patch | undefined;
}

export interface EventPartHeadEncoded {
  readonly _tag: "Event";
  readonly uuid: Uint8Array;
  readonly sessionId: string | undefined;
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
  readonly prompt: Event.EventPromptEncoded | undefined;
  readonly patch: Prompt.PatchEncoded | undefined;
}

export const EventPartHead = Schema.Struct({
  _tag: Schema.tag("Event"),
  uuid: UuidFromByte,
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: TimestampInt,
  startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
  prompt: Schema.requiredKey(Schema.optional(Event.EventPrompt)),
  patch: Schema.requiredKey(Schema.optional(Prompt.Patch)),
}) satisfies Schema.Codec<EventPartHead, EventPartHeadEncoded>;

export interface EventPartBodyEncoded {
  readonly event: { _tag: string; data: unknown };
}

export const EventPartBody = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  EventExtkit.Events<Extkit>,
  EventPartBodyEncoded["event"],
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> =>
  // SAFETY: the prompt delta travels in the head, so the body is `{ _tag, data }`.
  EventExtkit.Events(eventExtkit) as Schema.Codec<
    EventExtkit.Events<Extkit>,
    EventPartBodyEncoded["event"],
    EventExtkit.DecodingServices<Extkit>,
    EventExtkit.EncodingServices<Extkit>
  >;

export const EventPart = <Extkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: Extkit;
}): Schema.Codec<
  Session.EventPart<Extkit>,
  EventPartHeadEncoded & EventPartBodyEncoded,
  EventExtkit.DecodingServices<Extkit>,
  EventExtkit.EncodingServices<Extkit>
> => {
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

export interface MetricPartHead {
  readonly _tag: "Metric";
  readonly uuid: string;
  readonly timestamp: DateTime.Utc;
  readonly startTimestamp: DateTime.Utc | undefined;
  readonly attach: readonly [string, ...Array<string>] | undefined;
}

export interface MetricPartHeadEncoded {
  readonly _tag: "Metric";
  readonly uuid: Uint8Array;
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
  readonly attach: readonly [string, ...Array<string>] | undefined;
}

export const MetricPartHead = Schema.Struct({
  _tag: Schema.tag("Metric"),
  uuid: UuidFromByte,
  timestamp: TimestampInt,
  startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
  attach: Schema.NonEmptyArray(Schema.String).pipe(Schema.optional, Schema.requiredKey),
}) satisfies Schema.Codec<MetricPartHead, MetricPartHeadEncoded>;

export interface MetricPartBodyEncoded {
  readonly metric: { _tag: string; data: unknown };
}

export const MetricPartBody = <Extkit extends MetricExtkit.Any>({
  metricExtkit,
}: {
  metricExtkit: Extkit;
}): Schema.Codec<
  MetricExtkit.Metrics<Extkit>,
  MetricPartBodyEncoded["metric"],
  MetricExtkit.DecodingServices<Extkit>,
  MetricExtkit.EncodingServices<Extkit>
> =>
  // SAFETY: attachments travel in the head, so the body is `{ _tag, data }`.
  MetricExtkit.Metrics(metricExtkit) as Schema.Codec<
    MetricExtkit.Metrics<Extkit>,
    MetricPartBodyEncoded["metric"],
    MetricExtkit.DecodingServices<Extkit>,
    MetricExtkit.EncodingServices<Extkit>
  >;

export const MetricPart = <Extkit extends MetricExtkit.Any>({
  metricExtkit,
}: {
  metricExtkit: Extkit;
}): Schema.Codec<
  Session.MetricPart<Extkit>,
  MetricPartHeadEncoded & MetricPartBodyEncoded,
  MetricExtkit.DecodingServices<Extkit>,
  MetricExtkit.EncodingServices<Extkit>
> => {
  const wire = Schema.Struct({
    ...MetricPartHead.fields,
    metric: MetricPartBody({ metricExtkit }),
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

export interface ResponsePartHead {
  readonly _tag: "Response";
  readonly uuid: string;
  readonly sessionId: string | undefined;
  readonly timestamp: DateTime.Utc;
  readonly startTimestamp: DateTime.Utc | undefined;
}

export interface ResponsePartHeadEncoded {
  readonly _tag: "Response";
  readonly uuid: Uint8Array;
  readonly sessionId: string | undefined;
  readonly timestamp: number;
  readonly startTimestamp: number | undefined;
}

export const ResponsePartHead = Schema.Struct({
  _tag: Schema.tag("Response"),
  uuid: UuidFromByte,
  sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
  timestamp: TimestampInt,
  startTimestamp: Schema.requiredKey(Schema.optional(TimestampInt)),
}) satisfies Schema.Codec<ResponsePartHead, ResponsePartHeadEncoded>;

/**
 * Defines the response and extra fields stored in a response-part body.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePartBody = <T extends Toolkit.Any, K extends ExtraExtkit.Any>(kits: {
  toolkit: T;
  extraExtkit: K;
}) =>
  Schema.Struct({
    response: Response.Response<T>({ toolkit: kits.toolkit }),
    ...Extra.partFields<K, "response">(kits.extraExtkit, "response"),
  });

/**
 * The encoded form of a response-part body.
 *
 * @stability stable
 * @category models
 */
export type ResponsePartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePartBody<Toolkit.Any, ExtraExtkit.Any>>
>;

/**
 * Describes a response part on the wire, with plugin data in its body.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePart = <T extends Toolkit.Any, K extends ExtraExtkit.Any>(kits: {
  toolkit: T;
  extraExtkit: K;
}) =>
  Schema.Struct({
    ...ResponsePartHead.fields,
    ...ResponsePartBody<T, K>(kits).fields,
  });

/**
 * Identifies a session record without reading its body.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPartHead = Schema.TaggedStruct("Session", { uuid: UuidFromByte });

export type SessionPartHeadEncoded = typeof SessionPartHead.Encoded;

const SessionPartBody = <K extends ExtraExtkit.Any>(extraExtkit: K) =>
  Schema.Struct({
    session: Schema.Union([
      Trajectory.MainSession,
      Trajectory.SubSession,
      Trajectory.ResumeSession,
    ]),
    ...Extra.partFields<K, "session">(extraExtkit, "session"),
  });

/**
 * Converts the binary session header and plugin-aware body to a trajectory part.
 *
 * @stability stable
 * @category schemas
 */
export const SessionPart = <K extends ExtraExtkit.Any>(extraExtkit: K) =>
  Schema.Struct({ ...SessionPartHead.fields, ...SessionPartBody<K>(extraExtkit).fields });
