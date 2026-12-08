import { Effect, Schema, Sink, type Stream } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import * as Extkits from "#/Extkits.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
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

export const ResponsePart = <T extends Toolkit.Any, K extends ExtraExtkit.Any>({
  toolkit,
  extraExtkit,
}: {
  toolkit: T;
  extraExtkit: K;
}) =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    response: Response.Response<T>({ toolkit }),
    ...Extra.partFields<K, "response">(extraExtkit, "response"),
  });

export type ResponsePart<T extends Toolkit.Any, K extends ExtraExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof ResponsePart<T, K>>
>;

export type ResponsePartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePart<Toolkit.Any, ExtraExtkit.Any>>
>;

export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: Uuid,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  ...Metric.MetricAttach.fields,
});

export type MetricPartMeta = Schema.Schema.Type<typeof MetricPartMeta>;

export type MetricPartMetaEncoded = Schema.Codec.Encoded<typeof MetricPartMeta>;

export const MetricPart = <K extends MetricExtkit.Any>({ metricExtkit }: { metricExtkit: K }) =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    metric: MetricExtkit.Metrics(metricExtkit),
  });

export type MetricPart<K extends MetricExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPart<K>>
>;

export type MetricPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPart<MetricExtkit.Any>>
>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: Uuid,
  sessionId: Schema.optional(Schema.Finite),
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
});

export type EventPartMeta = Schema.Schema.Type<typeof EventPartMeta>;

export type EventPartMetaEncoded = Schema.Codec.Encoded<typeof EventPartMeta>;

export const EventPart = <EventExtkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: EventExtkit;
}) =>
  Schema.Struct({
    ...EventPartMeta.fields,
    event: EventExtkit.Events(eventExtkit),
  });

export type EventPart<EventExtkit extends EventExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPart<EventExtkit>>
>;

export type EventPartEncoded = Schema.Codec.Encoded<ReturnType<typeof EventPart<EventExtkit.Any>>>;

export const SessionParts = <E extends Extkits.Any>(extkits: E) =>
  Schema.Union([
    ResponsePart<E["toolkit"], E["extraExtkit"]>({
      toolkit: extkits.toolkit,
      extraExtkit: extkits.extraExtkit,
    }),
    MetricPart<E["metricExtkit"]>(extkits),
    EventPart<E["eventExtkit"]>(extkits),
  ]);

export type SessionParts<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionParts<Extkits>>
>;

export type SessionPartsEncoded<Extkits extends Extkits.Any> = Schema.Codec.Encoded<
  ReturnType<typeof SessionParts<Extkits>>
>;

export const SessionPartMetas = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]);

export type SessionPartMetas = Schema.Schema.Type<typeof SessionPartMetas>;

export type SessionPartMetasEncoded = Schema.Codec.Encoded<typeof SessionPartMetas>;

export const parts = <Extkits extends Extkits.Any>(extkits: Extkits) => {
  const respSchema = ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>({
    toolkit: extkits.toolkit,
    extraExtkit: extkits.extraExtkit,
  });

  const metricSchema = MetricPart<Extkits["metricExtkit"]>(extkits);
  const eventSchema = EventPart<Extkits["eventExtkit"]>(extkits);
  const promptSchema = EventPart({ eventExtkit: EventExtkit.core });

  type ResponsePartInput = (typeof respSchema)["~type.make.in"];

  type MetricPartInput<K extends MetricExtkit.Any> = ReturnType<
    typeof MetricPart<K>
  >["~type.make.in"];

  type EventPartInput<K extends EventExtkit.Any> = ReturnType<typeof EventPart<K>>["~type.make.in"];

  type PromptPartInput<K extends EventExtkit.Any> = Omit<EventPartInput<K>, "event"> &
    Event.EventPrompt;

  return {
    prompt: (input: PromptPartInput<Extkits["eventExtkit"]>) => {
      const { content, modelId, ...rest } = input;

      return promptSchema.make({
        ...rest,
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
  _stream: SessionStream<Extkits, E, R>,
): Effect.Effect<Prompt.Prompt, TrajectoryError | E, R> => {
  throw new Error("Not implemented");
};

export const promptSink = <Extkits extends Extkits.Any>(): Sink.Sink<
  Prompt.Prompt,
  SessionParts<Extkits>,
  TrajectoryError
> => {
  throw new Error("Not implemented");
};
