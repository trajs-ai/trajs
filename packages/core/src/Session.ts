import { Effect, Schema, Sink, Stream } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import * as Extkits from "#/Extkits.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { advance } from "#/internal/prompt.ts";
import { Uuid, TimestampString } from "#/internal/schema.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export class SessionMetadata extends Schema.Class<
  SessionMetadata,
  { readonly brand: unique symbol }
>("SessionMetadata")({
  sessionId: Schema.Finite,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export const ResponsePartMeta = Schema.TaggedStruct("Response", {
  uuid: Uuid,
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
});

export type ResponsePartMeta = Schema.Schema.Type<typeof ResponsePartMeta>;

export type ResponsePartMetaEncoded = Schema.Codec.Encoded<typeof ResponsePartMeta>;

export const ResponsePartBody = <Toolkit extends Toolkit.Any, ExtraExtkit extends ExtraExtkit.Any>({
  toolkit,
  extraExtkit,
}: {
  toolkit: Toolkit;
  extraExtkit: ExtraExtkit;
}) =>
  Schema.Struct({
    response: Response.Response<Toolkit>({ toolkit }),
    extra: Extra.fields(extraExtkit, "response"),
  });

export type ResponsePartBody<
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtkit.Any,
> = Schema.Schema.Type<ReturnType<typeof ResponsePartBody<Toolkit, ExtraExtkit>>>;

export type ResponsePartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePartBody<Toolkit.Any, ExtraExtkit.Any>>
>;

export const ResponsePart = <Toolkit extends Toolkit.Any, ExtraExtkit extends ExtraExtkit.Any>({
  toolkit,
  extraExtkit,
}: {
  toolkit: Toolkit;
  extraExtkit: ExtraExtkit;
}) =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...ResponsePartBody({ toolkit, extraExtkit }).fields,
  });

export type ResponsePart<
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtkit.Any,
> = Schema.Schema.Type<ReturnType<typeof ResponsePart<Toolkit, ExtraExtkit>>>;

export type ResponsePartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePart<Toolkit.Any, ExtraExtkit.Any>>
>;

export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: Uuid,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  // A reader without the extension cannot decode the body's member, so the tag sits in the meta.
  extTag: Schema.String,
  ...Metric.MetricAttach.fields,
});

export type MetricPartMeta = Schema.Schema.Type<typeof MetricPartMeta>;

export type MetricPartMetaEncoded = Schema.Codec.Encoded<typeof MetricPartMeta>;

export const MetricPartBody = <MetricExtkit extends MetricExtkit.Any>({
  metricExtkit,
}: {
  metricExtkit: MetricExtkit;
}) =>
  Schema.Struct({
    metric: MetricExtkit.Metrics(metricExtkit),
  });

export type MetricPartBody<MetricExtkit extends MetricExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPartBody<MetricExtkit>>
>;

export type MetricPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPartBody<MetricExtkit.Any>>
>;

export const MetricPart = <MetricExtkit extends MetricExtkit.Any>({
  metricExtkit,
}: {
  metricExtkit: MetricExtkit;
}) =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...MetricPartBody({ metricExtkit }).fields,
  });

export type MetricPart<MetricExtkit extends MetricExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPart<MetricExtkit>>
>;

export type MetricPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPart<MetricExtkit.Any>>
>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: Uuid,
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  // A reader without the extension cannot decode the body's member, so the tag sits in the meta.
  extTag: Schema.String,
});

export type EventPartMeta = Schema.Schema.Type<typeof EventPartMeta>;

export type EventPartMetaEncoded = Schema.Codec.Encoded<typeof EventPartMeta>;

export const EventPartBody = <EventExtkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: EventExtkit;
}) =>
  Schema.Struct({
    event: EventExtkit.Events(eventExtkit),
  });

export type EventPartBody<EventExtkit extends EventExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPartBody<EventExtkit>>
>;

export type EventPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof EventPartBody<EventExtkit.Any>>
>;

export const EventPart = <EventExtkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: EventExtkit;
}) =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...EventPartBody({ eventExtkit }).fields,
  });

export type EventPart<EventExtkit extends EventExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPart<EventExtkit>>
>;

export type EventPartEncoded = Schema.Codec.Encoded<ReturnType<typeof EventPart<EventExtkit.Any>>>;

export const SessionParts = <Extkits extends Extkits.Any>(extkits: Extkits) =>
  Schema.Union([
    ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>({
      toolkit: extkits.toolkit,
      extraExtkit: extkits.extraExtkit,
    }),
    MetricPart<Extkits["metricExtkit"]>(extkits),
    EventPart<Extkits["eventExtkit"]>(extkits),
  ]);

export type SessionParts<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionParts<Extkits>>
>;

export type SessionPartsEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionParts<Extkits.Any>>
>;

export const SessionPartMetas = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]);

export type SessionPartMetas = Schema.Schema.Type<typeof SessionPartMetas>;

export type SessionPartMetasEncoded = Schema.Codec.Encoded<typeof SessionPartMetas>;

// A prompt sits outside an extension's data, so the core tag states it and a
// reader needs no declared extension to read it.
export const PromptPart = EventPart({ eventExtkit: EventExtkit.core });

export const parts = <Extkits extends Extkits.Any>(extkits: Extkits) => {
  const respSchema = ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>({
    toolkit: extkits.toolkit,
    extraExtkit: extkits.extraExtkit,
  });

  const metricSchema = MetricPart<Extkits["metricExtkit"]>(extkits);
  const eventSchema = EventPart<Extkits["eventExtkit"]>(extkits);

  type ResponsePartInput = (typeof respSchema)["~type.make.in"];

  type MetricPartInput<MetricExtkit extends MetricExtkit.Any> = ReturnType<
    typeof MetricPart<MetricExtkit>
  >["~type.make.in"];

  type EventPartInput<EventExtkit extends EventExtkit.Any> = ReturnType<
    typeof EventPart<EventExtkit>
  >["~type.make.in"];

  type PromptPartInput<EventExtkit extends EventExtkit.Any> = Omit<
    EventPartInput<EventExtkit>,
    "event" | "extTag"
  > &
    Event.EventPrompt;

  return {
    prompt: (input: PromptPartInput<Extkits["eventExtkit"]>) => {
      const { content, modelId, ...rest } = input;

      return PromptPart.make({
        ...rest,
        extTag: EventExt.UserInput.tag,
        event: Event.Event(EventExt.UserInput).make({ prompt: { content, modelId } }),
      });
    },
    response: (input: ResponsePartInput) => respSchema.make(input),
    metric: (input: MetricPartInput<Extkits["metricExtkit"]>) => metricSchema.make(input),
    event: (input: EventPartInput<Extkits["eventExtkit"]>) => eventSchema.make(input),
  };
};

export type SessionStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  SessionParts<Extkits>,
  TrajectoryError | E,
  R
>;

export const toPrompt = <Extkits extends Extkits.Any, E = never, R = never>(
  stream: SessionStream<Extkits, E, R>,
): Effect.Effect<Prompt.Prompt, TrajectoryError | E, R> =>
  Stream.runFoldEffect(stream, () => Prompt.empty, advance);

export const promptSink = <Extkits extends Extkits.Any>(): Sink.Sink<
  Prompt.Prompt,
  SessionParts<Extkits>,
  never,
  TrajectoryError
> => Sink.reduceEffect(() => Prompt.empty, advance);
