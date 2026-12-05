import { Effect, Option, Schema, Sink, Stream } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as EventExtkit from "#/EventExtkit.ts";
import * as Extkits from "#/Extkits.ts";
import * as ExtraExtkit from "#/ExtraExtkit.ts";
import * as Extra from "#/internal/extra.ts";
import { TimestampString, Uuid } from "#/internal/schema.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Response from "#/Response.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export class SessionMetadata extends Schema.Class<
  SessionMetadata,
  { readonly brand: unique symbol }
>("SessionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

/**
 * Creates a response part using its toolkit and plugin declarations.
 *
 * @stability stable
 * @category schemas
 */
export const ResponsePart = <T extends Toolkit.Any, K extends ExtraExtkit.Any>(kits: {
  toolkit: T;
  extraExtkit: K;
}) =>
  Schema.TaggedStruct("Response", {
    timestamp: TimestampString,
    startTimestamp: Schema.requiredKey(Schema.optional(TimestampString)),
    sessionId: Schema.requiredKey(Schema.optional(Schema.String)),
    uuid: Uuid,
    response: Response.Response<T>({ toolkit: kits.toolkit }),
    ...Extra.partFields<K, "response">(kits.extraExtkit, "response"),
  });

export type ResponsePart<T extends Toolkit.Any, K extends ExtraExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof ResponsePart<T, K>>
>;

export type ResponsePartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePart<Toolkit.Any, ExtraExtkit.Any>>
>;

export const MetricPart = <K extends MetricExtkit.Any>({ metricExtkit }: { metricExtkit: K }) =>
  Schema.TaggedStruct("Metric", {
    timestamp: TimestampString,
    startTimestamp: Schema.optional(TimestampString),
    uuid: Uuid,
    metric: MetricExtkit.Metrics(metricExtkit),
  });

export type MetricPart<K extends MetricExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPart<K>>
>;

export type MetricPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPart<MetricExtkit.Any>>
>;

export const EventPart = <EventExtkit extends EventExtkit.Any>({
  eventExtkit,
}: {
  eventExtkit: EventExtkit;
}) =>
  Schema.TaggedStruct("Event", {
    timestamp: TimestampString,
    startTimestamp: Schema.optional(TimestampString),
    sessionId: Schema.optional(Schema.String),
    uuid: Uuid,
    event: EventExtkit.Events(eventExtkit),
  });

export type EventPart<EventExtkit extends EventExtkit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPart<EventExtkit>>
>;

export type EventPartEncoded = Schema.Codec.Encoded<ReturnType<typeof EventPart<EventExtkit.Any>>>;

export const SessionPart = <E extends Extkits.Any>(extkits: E) =>
  Schema.Union([
    ResponsePart<E["toolkit"], E["extraExtkit"]>({
      toolkit: extkits.toolkit,
      extraExtkit: extkits.extraExtkit,
    }),
    MetricPart<E["metricExtkit"]>(extkits),
    EventPart<E["eventExtkit"]>(extkits),
  ]);

export type SessionPart<Extkits extends Extkits.Any> = Schema.Schema.Type<
  ReturnType<typeof SessionPart<Extkits>>
>;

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

export interface SessionFile<Extkits extends Extkits.Any, E = never, R = never> {
  length: Effect.Effect<number, E, R>;
  at(index: number): Effect.Effect<SessionPart<Extkits>, TrajectoryError | E, R>;
  atRange(
    start: number,
    end: number,
  ): Effect.Effect<ReadonlyArray<SessionPart<Extkits>>, TrajectoryError | E, R>;
}

export type SessionStream<Extkits extends Extkits.Any, E = never, R = never> = Stream.Stream<
  SessionPart<Extkits>,
  TrajectoryError | E,
  R
>;

export const asStream = <Extkits extends Extkits.Any, E = never, R = never>(
  file: SessionFile<Extkits, E, R>,
  { chunkSize = 64 }: { chunkSize?: number } = {},
): SessionStream<Extkits, E, R> =>
  Effect.gen(function* () {
    const length = yield* file.length;
    const size = Math.max(1, Math.floor(chunkSize) || 0);

    return Stream.paginate(0, (start) => {
      const end = Math.min(start + size, length);

      return file
        .atRange(start, end)
        .pipe(
          Effect.map(
            (parts) => [parts, end < length ? Option.some(end) : Option.none<number>()] as const,
          ),
        );
    });
  }).pipe(Stream.unwrap);

export const foldSink = <Extkits extends Extkits.Any>(): Sink.Sink<
  Event.EventPrompt,
  SessionPart<Extkits>,
  TrajectoryError
> => {
  throw new Error("Not implemented");
};

export const fold = <Extkits extends Extkits.Any, E = never, R = never>(
  _stream: SessionStream<Extkits, E, R>,
): Effect.Effect<Event.EventPrompt, TrajectoryError | E, R> => {
  throw new Error("Not implemented");
};
