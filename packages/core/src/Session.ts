import { type DateTime, Effect, Match, Schema, Sink, Stream } from "effect";
import { dual } from "effect/Function";

import * as EventExt from "#/EventExtension.ts";
import * as EventExtKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import { advance } from "#/internal/prompt.ts";
import { TimestampString, Uuid } from "#/internal/schema.ts";
import * as MetricExt from "#/MetricExtension.ts";
import * as MetricExtKit from "#/MetricExtensionKit.ts";
import * as Prompt from "#/Prompt.ts";
import * as RespExt from "#/ResponseExtension.ts";
import * as RespExtKit from "#/ResponseExtensionKit.ts";
import * as ToolExtKit from "#/ToolExtensionKit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export type ResponsePartMeta = Readonly<{
  _tag: "Response";
  uuid: string;
  sessionId: number;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
}>;

export type ResponsePartMetaEncoded = Readonly<{
  _tag: "Response";
  uuid: string;
  sessionId: number;
  timestamp: string;
  startTimestamp?: string;
}>;

export const ResponsePartMeta: Schema.TaggedStruct<
  "Response",
  {
    readonly uuid: typeof Uuid;
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampString;
    readonly startTimestamp: Schema.optional<typeof TimestampString>;
  }
> = Schema.TaggedStruct("Response", {
  uuid: Uuid,
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
}) satisfies Schema.Codec<ResponsePartMeta, ResponsePartMetaEncoded>;

export type ResponsePartBody<
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
> = Readonly<{
  response: RespExt.Response<ToolExtkit["exts"], ResponseExtkit["exts"]>;
}>;

export type ResponsePartBodyEncoded = Readonly<{
  response: RespExt.ResponseEncoded;
}>;

type ResponsePartBodyFields<
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
> = {
  readonly response: Schema.Codec<
    RespExt.Response<ToolExtkit["exts"], ResponseExtkit["exts"]>,
    RespExt.ResponseEncoded,
    RespExt.ResponseDecodingServices<ResponseExtkit["exts"]>,
    RespExt.ResponseEncodingServices<ResponseExtkit["exts"]>
  >;
};

export const ResponsePartBody = <
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
>({
  tool,
  response,
}: Readonly<{
  tool: ToolExtkit;
  response: ResponseExtkit;
}>): Schema.Struct<ResponsePartBodyFields<ToolExtkit, ResponseExtkit>> => {
  const toolExts = tool.exts;
  const responseExts = response.exts;

  const schema = Schema.Struct({
    response: RespExt.Response<ToolExtkit["exts"], ResponseExtkit["exts"]>(toolExts, responseExts),
  });

  return schema satisfies Schema.Codec<
    ResponsePartBody<ToolExtkit, ResponseExtkit>,
    ResponsePartBodyEncoded,
    RespExt.ResponseDecodingServices<ResponseExtkit["exts"]>,
    RespExt.ResponseEncodingServices<ResponseExtkit["exts"]>
  >;
};

export type ResponsePart<
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
> = Readonly<{
  _tag: "Response";
  uuid: string;
  sessionId: number;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  response: RespExt.Response<ToolExtkit["exts"], ResponseExtkit["exts"]>;
}>;

export type AnyResponsePart = ResponsePart<ToolExtKit.Any, RespExtKit.Any>;

export type ResponsePartEncoded = Readonly<{
  _tag: "Response";
  uuid: string;
  sessionId: number;
  timestamp: string;
  startTimestamp?: string;
  response: RespExt.ResponseEncoded;
}>;

type ResponsePartFields<
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
> = typeof ResponsePartMeta.fields & ResponsePartBodyFields<ToolExtkit, ResponseExtkit>;

export const ResponsePart = <
  ToolExtkit extends ToolExtKit.Any,
  ResponseExtkit extends RespExtKit.Any,
>({
  tool,
  response,
}: Readonly<{
  tool: ToolExtkit;
  response: ResponseExtkit;
}>): Schema.Struct<ResponsePartFields<ToolExtkit, ResponseExtkit>> =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...ResponsePartBody({ tool, response }).fields,
  }) satisfies Schema.Codec<
    ResponsePart<ToolExtkit, ResponseExtkit>,
    ResponsePartEncoded,
    RespExt.ResponseDecodingServices<ResponseExtkit["exts"]>,
    RespExt.ResponseEncodingServices<ResponseExtkit["exts"]>
  >;

export type MetricPartMeta = Readonly<{
  _tag: "Metric";
  uuid: string;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  extTag: string;
  attach?: readonly [string, ...Array<string>];
}>;

export type MetricPartMetaEncoded = Readonly<{
  _tag: "Metric";
  uuid: string;
  timestamp: string;
  startTimestamp?: string;
  extTag: string;
  attach?: readonly [string, ...Array<string>];
}>;

export const MetricPartMeta: Schema.TaggedStruct<
  "Metric",
  {
    readonly uuid: typeof Uuid;
    readonly timestamp: typeof TimestampString;
    readonly startTimestamp: Schema.optional<typeof TimestampString>;
    readonly extTag: Schema.String;
    readonly attach: Schema.optional<Schema.NonEmptyArray<Schema.String>>;
  }
> = Schema.TaggedStruct("Metric", {
  uuid: Uuid,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  extTag: Schema.String,
  ...MetricExt.MetricAttach.fields,
}) satisfies Schema.Codec<MetricPartMeta, MetricPartMetaEncoded>;

export type MetricPartBody<MetricExtkit extends MetricExtKit.Any> = Readonly<{
  metric: MetricExtKit.Metrics<MetricExtkit>;
}>;

export type MetricPartBodyEncoded = Readonly<{
  metric: MetricExtKit.MetricsEncoded;
}>;

type MetricPartBodyFields<MetricExtkit extends MetricExtKit.Any> = {
  readonly metric: Schema.Codec<
    MetricExtKit.Metrics<MetricExtkit>,
    MetricExtKit.MetricsEncoded,
    MetricExtKit.DecodingServices<MetricExtkit>,
    MetricExtKit.EncodingServices<MetricExtkit>
  >;
};

export const MetricPartBody = <MetricExtkit extends MetricExtKit.Any>({
  metric,
}: Readonly<{
  metric: MetricExtkit;
}>): Schema.Struct<MetricPartBodyFields<MetricExtkit>> =>
  Schema.Struct({
    metric: MetricExtKit.Metrics(metric),
  }) satisfies Schema.Codec<
    MetricPartBody<MetricExtkit>,
    MetricPartBodyEncoded,
    MetricExtKit.DecodingServices<MetricExtkit>,
    MetricExtKit.EncodingServices<MetricExtkit>
  >;

export type MetricPart<MetricExtkit extends MetricExtKit.Any> = Readonly<{
  _tag: "Metric";
  uuid: string;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  extTag: string;
  attach?: readonly [string, ...Array<string>];
  metric: MetricExtKit.Metrics<MetricExtkit>;
}>;

export type AnyMetricPart = MetricPart<MetricExtKit.Any>;

export type MetricPartEncoded = Readonly<{
  _tag: "Metric";
  uuid: string;
  timestamp: string;
  startTimestamp?: string;
  extTag: string;
  attach?: readonly [string, ...Array<string>];
  metric: MetricExtKit.MetricsEncoded;
}>;

type MetricPartFields<MetricExtkit extends MetricExtKit.Any> = typeof MetricPartMeta.fields &
  MetricPartBodyFields<MetricExtkit>;

export const MetricPart = <MetricExtkit extends MetricExtKit.Any>({
  metric,
}: Readonly<{
  metric: MetricExtkit;
}>): Schema.Struct<MetricPartFields<MetricExtkit>> =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...MetricPartBody({ metric }).fields,
  }) satisfies Schema.Codec<
    MetricPart<MetricExtkit>,
    MetricPartEncoded,
    MetricExtKit.DecodingServices<MetricExtkit>,
    MetricExtKit.EncodingServices<MetricExtkit>
  >;

export type EventPartMeta = Readonly<{
  _tag: "Event";
  uuid: string;
  sessionId: number;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  extTag: string;
}>;

export type EventPartMetaEncoded = Readonly<{
  _tag: "Event";
  uuid: string;
  sessionId: number;
  timestamp: string;
  startTimestamp?: string;
  extTag: string;
}>;

export const EventPartMeta: Schema.TaggedStruct<
  "Event",
  {
    readonly uuid: typeof Uuid;
    readonly sessionId: Schema.Finite;
    readonly timestamp: typeof TimestampString;
    readonly startTimestamp: Schema.optional<typeof TimestampString>;
    readonly extTag: Schema.String;
  }
> = Schema.TaggedStruct("Event", {
  uuid: Uuid,
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  extTag: Schema.String,
}) satisfies Schema.Codec<EventPartMeta, EventPartMetaEncoded>;

export type EventPartBody<EventExtkit extends EventExtKit.Any> = Readonly<{
  event: EventExtKit.Events<EventExtkit>;
}>;

export type EventPartBodyEncoded = Readonly<{
  event: EventExtKit.EventsEncoded;
}>;

type EventPartBodyFields<EventExtkit extends EventExtKit.Any> = {
  readonly event: Schema.Codec<
    EventExtKit.Events<EventExtkit>,
    EventExtKit.EventsEncoded,
    EventExtKit.DecodingServices<EventExtkit>,
    EventExtKit.EncodingServices<EventExtkit>
  >;
};

export const EventPartBody = <EventExtkit extends EventExtKit.Any>({
  event,
}: Readonly<{
  event: EventExtkit;
}>): Schema.Struct<EventPartBodyFields<EventExtkit>> =>
  Schema.Struct({
    event: EventExtKit.Events(event),
  }) satisfies Schema.Codec<
    EventPartBody<EventExtkit>,
    EventPartBodyEncoded,
    EventExtKit.DecodingServices<EventExtkit>,
    EventExtKit.EncodingServices<EventExtkit>
  >;

export type EventPart<EventExtkit extends EventExtKit.Any> = Readonly<{
  _tag: "Event";
  uuid: string;
  sessionId: number;
  timestamp: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  extTag: string;
  event: EventExtKit.Events<EventExtkit>;
}>;

export type AnyEventPart = EventPart<EventExtKit.Any>;

export type EventPartEncoded = Readonly<{
  _tag: "Event";
  uuid: string;
  sessionId: number;
  timestamp: string;
  startTimestamp?: string;
  extTag: string;
  event: EventExtKit.EventsEncoded;
}>;

type EventPartFields<EventExtkit extends EventExtKit.Any> = typeof EventPartMeta.fields &
  EventPartBodyFields<EventExtkit>;

export const EventPart = <EventExtkit extends EventExtKit.Any>({
  event,
}: Readonly<{
  event: EventExtkit;
}>): Schema.Struct<EventPartFields<EventExtkit>> =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...EventPartBody({ event }).fields,
  }) satisfies Schema.Codec<
    EventPart<EventExtkit>,
    EventPartEncoded,
    EventExtKit.DecodingServices<EventExtkit>,
    EventExtKit.EncodingServices<EventExtkit>
  >;

export type SessionParts<Extkits extends ExtensionKits.Any> =
  | ResponsePart<Extkits["tool"], Extkits["response"]>
  | MetricPart<Extkits["metric"]>
  | EventPart<Extkits["event"]>;

export type AnySessionParts = SessionParts<ExtensionKits.Any>;

export type SessionPartsEncoded = ResponsePartEncoded | MetricPartEncoded | EventPartEncoded;

export type SessionPartsDecodingServices<Extkits extends ExtensionKits.Any> =
  | RespExt.ResponseDecodingServices<Extkits["response"]["exts"]>
  | MetricExtKit.DecodingServices<Extkits["metric"]>
  | EventExtKit.DecodingServices<Extkits["event"]>;

export type SessionPartsEncodingServices<Extkits extends ExtensionKits.Any> =
  | RespExt.ResponseEncodingServices<Extkits["response"]["exts"]>
  | MetricExtKit.EncodingServices<Extkits["metric"]>
  | EventExtKit.EncodingServices<Extkits["event"]>;

export type SessionPartsSchema<Extkits extends ExtensionKits.Any> = Schema.Codec<
  SessionParts<Extkits>,
  SessionPartsEncoded,
  SessionPartsDecodingServices<Extkits>,
  SessionPartsEncodingServices<Extkits>
>;

const makeSessionParts = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): SessionPartsSchema<Extkits> =>
  Schema.Union([
    ResponsePart<Extkits["tool"], Extkits["response"]>({
      tool: extkits.tool,
      response: extkits.response,
    }),
    MetricPart<Extkits["metric"]>({ metric: extkits.metric }),
    EventPart<Extkits["event"]>({ event: extkits.event }),
  ]) satisfies Schema.Codec<
    SessionParts<Extkits>,
    SessionPartsEncoded,
    SessionPartsDecodingServices<Extkits>,
    SessionPartsEncodingServices<Extkits>
  >;

export const SessionParts: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => SessionPartsSchema<Extkits> = makeSessionParts;

export type SessionPartMetas = ResponsePartMeta | MetricPartMeta | EventPartMeta;

export type SessionPartMetasEncoded =
  | ResponsePartMetaEncoded
  | MetricPartMetaEncoded
  | EventPartMetaEncoded;

export const SessionPartMetas: Schema.Union<
  readonly [typeof ResponsePartMeta, typeof MetricPartMeta, typeof EventPartMeta]
> = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]) satisfies Schema.Codec<
  SessionPartMetas,
  SessionPartMetasEncoded
>;

export const toMeta = <Extkits extends ExtensionKits.Any>(
  part: SessionParts<Extkits>,
): SessionPartMetas =>
  Match.valueTags(part, {
    Response: ({ response: _response, ...meta }) => meta,
    Metric: ({ metric: _metric, ...meta }) => meta,
    Event: ({ event: _event, ...meta }) => meta,
  });

export const PromptPart: Schema.Struct<EventPartFields<typeof EventExtKit.core>> = EventPart({
  event: EventExtKit.core,
}) satisfies Schema.Codec<
  EventPart<typeof EventExtKit.core>,
  EventPartEncoded,
  EventExtKit.DecodingServices<typeof EventExtKit.core>,
  EventExtKit.EncodingServices<typeof EventExtKit.core>
>;

export const parts = <Extkits extends ExtensionKits.Any>(extkits: Extkits) => {
  const respSchema = ResponsePart<Extkits["tool"], Extkits["response"]>({
    tool: extkits.tool,
    response: extkits.response,
  });

  const metricSchema = MetricPart<Extkits["metric"]>({
    metric: extkits.metric,
  });

  const eventSchema = EventPart<Extkits["event"]>({
    event: extkits.event,
  });

  type ResponsePartInput = (typeof respSchema)["~type.make.in"];

  type MetricPartInput = (typeof metricSchema)["~type.make.in"];

  type EventPartInput = (typeof eventSchema)["~type.make.in"];

  type PromptPartInput = Omit<(typeof PromptPart)["~type.make.in"], "event" | "extTag"> &
    EventExt.EventPrompt;

  return {
    prompt: (input: PromptPartInput) => {
      const { content, modelId, ...rest } = input;

      return PromptPart.make({
        ...rest,
        extTag: EventExt.UserInput.tag,
        event: EventExt.UserInput.event.make({
          prompt: { content, modelId },
          data: {},
        }),
      });
    },
    response: (input: ResponsePartInput) => respSchema.make(input),
    metric: (input: MetricPartInput) => metricSchema.make(input),
    event: (input: EventPartInput) => eventSchema.make(input),
  };
};

export type Session<Extkits extends ExtensionKits.Any, E = never, R = never> = Stream.Stream<
  SessionParts<Extkits>,
  E,
  R
>;

export type UnknownSession<E = never, R = never> = Session<ExtensionKits.Empty, E, R>;

// Retypes only: nothing is decoded, so a payload keeps whatever the writer produced.
// Declarations in `extkits` win over `self`'s on a shared tag.
export const withKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: Session<Extkits, E, R>,
  ) => Session<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Session<Extkits, E, R>,
    extkits: Kits,
  ): Session<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Session<Extkits, E, R>,
    _extkits: Kits,
  ): Session<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(self: Session<Extkits, E, R>) => Session<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Session<Extkits, E, R>,
    extkits: Kits,
  ): Session<Kits, E, R>;
} = dual(
  (args) => Stream.isStream(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: Session<Extkits, E, R>,
    _extkits: Kits,
  ): Session<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const toPrompt = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  stream: Session<Extkits, E, R>,
): Effect.Effect<Prompt.Prompt, TrajectoryError | E, R> =>
  Stream.runFoldEffect(stream, () => Prompt.empty, advance);

export const promptSink = <Extkits extends ExtensionKits.Any>(): Sink.Sink<
  Prompt.Prompt,
  SessionParts<Extkits>,
  never,
  TrajectoryError
> => Sink.reduceEffect(() => Prompt.empty, advance);
