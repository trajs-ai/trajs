import { type DateTime, Effect, Match, Schema, Sink, Stream } from "effect";
import { dual } from "effect/Function";

import * as EventExtension from "#/EventExtension.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import { advance } from "#/internal/prompt.ts";
import { TimestampString, Uuid } from "#/internal/schema.ts";
import * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Prompt from "#/Prompt.ts";
import * as ResponseExtension from "#/ResponseExtension.ts";
import * as ResponseExtensionKit from "#/ResponseExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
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

type ToolExtensions<ToolExtkit extends ToolExtensionKit.Any> = {
  readonly [Ext in ToolExtkit["exts"][number] as Ext["tag"]]: Ext;
};

type ResponseExtensions<ResponseExtkit extends ResponseExtensionKit.Any> = {
  readonly [Ext in ResponseExtkit["exts"][number] as Ext["tag"]]: Ext;
};

const toolExtensions = <ToolExtkit extends ToolExtensionKit.Any>(
  kit: ToolExtkit,
): ToolExtensions<ToolExtkit> => {
  // SAFETY: every tool extension is keyed by its tag.
  return Object.fromEntries(kit.exts.map((ext) => [ext.tag, ext])) as ToolExtensions<ToolExtkit>;
};

const responseExtensions = <ResponseExtkit extends ResponseExtensionKit.Any>(
  kit: ResponseExtkit,
): ResponseExtensions<ResponseExtkit> => {
  // SAFETY: every response extension is keyed by its tag.
  return Object.fromEntries(
    kit.exts.map((ext) => [ext.tag, ext]),
  ) as ResponseExtensions<ResponseExtkit>;
};

export type ResponsePartBody<
  ToolExtkit extends ToolExtensionKit.Any,
  ResponseExtkit extends ResponseExtensionKit.Any,
> = Readonly<{
  response: ResponseExtension.Response<
    ToolExtensions<ToolExtkit>,
    ResponseExtensions<ResponseExtkit>
  >;
}>;

export type ResponsePartBodyEncoded = Readonly<{
  response: ResponseExtension.ResponseEncoded;
}>;

export const ResponsePartBody = <
  ToolExtkit extends ToolExtensionKit.Any,
  ResponseExtkit extends ResponseExtensionKit.Any,
>({
  tool,
  response,
}: {
  tool: ToolExtkit;
  response: ResponseExtkit;
}) =>
  Schema.Struct({
    response: ResponseExtension.Response(toolExtensions(tool), responseExtensions(response)),
  });

export const ResponsePart = <
  ToolExtkit extends ToolExtensionKit.Any,
  ResponseExtkit extends ResponseExtensionKit.Any,
>({
  tool,
  response,
}: {
  tool: ToolExtkit;
  response: ResponseExtkit;
}) =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...ResponsePartBody({ tool, response }).fields,
  });

export type ResponsePart<
  ToolExtkit extends ToolExtensionKit.Any,
  ResponseExtkit extends ResponseExtensionKit.Any,
> = Schema.Schema.Type<ReturnType<typeof ResponsePart<ToolExtkit, ResponseExtkit>>>;

export type AnyResponsePart = ResponsePart<ToolExtensionKit.Any, ResponseExtensionKit.Any>;

export type ResponsePartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePart<ToolExtensionKit.Any, ResponseExtensionKit.Any>>
>;

export const MetricPartMeta = Schema.TaggedStruct("Metric", {
  uuid: Uuid,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  extTag: Schema.String,
  ...MetricExtension.MetricAttach.fields,
});

export type MetricPartMeta = Schema.Schema.Type<typeof MetricPartMeta>;

export type MetricPartMetaEncoded = Schema.Codec.Encoded<typeof MetricPartMeta>;

export const MetricPartBody = <MetricExtkit extends MetricExtensionKit.Any>({
  metric,
}: {
  metric: MetricExtkit;
}) =>
  Schema.Struct({
    metric: MetricExtensionKit.Metrics(metric),
  });

export type MetricPartBody<MetricExtkit extends MetricExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPartBody<MetricExtkit>>
>;

export type MetricPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPartBody<MetricExtensionKit.Any>>
>;

export const MetricPart = <MetricExtkit extends MetricExtensionKit.Any>({
  metric,
}: {
  metric: MetricExtkit;
}) =>
  Schema.Struct({
    ...MetricPartMeta.fields,
    ...MetricPartBody({ metric }).fields,
  });

export type MetricPart<MetricExtkit extends MetricExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof MetricPart<MetricExtkit>>
>;

export type AnyMetricPart = MetricPart<MetricExtensionKit.Any>;

export type MetricPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof MetricPart<MetricExtensionKit.Any>>
>;

export const EventPartMeta = Schema.TaggedStruct("Event", {
  uuid: Uuid,
  sessionId: Schema.Finite,
  timestamp: TimestampString,
  startTimestamp: Schema.optional(TimestampString),
  extTag: Schema.String,
});

export type EventPartMeta = Schema.Schema.Type<typeof EventPartMeta>;

export type EventPartMetaEncoded = Schema.Codec.Encoded<typeof EventPartMeta>;

export const EventPartBody = <EventExtkit extends EventExtensionKit.Any>({
  event,
}: {
  event: EventExtkit;
}) =>
  Schema.Struct({
    event: EventExtensionKit.Events(event),
  });

export type EventPartBody<EventExtkit extends EventExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPartBody<EventExtkit>>
>;

export type EventPartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof EventPartBody<EventExtensionKit.Any>>
>;

export const EventPart = <EventExtkit extends EventExtensionKit.Any>({
  event,
}: {
  event: EventExtkit;
}) =>
  Schema.Struct({
    ...EventPartMeta.fields,
    ...EventPartBody({ event }).fields,
  });

export type EventPart<EventExtkit extends EventExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof EventPart<EventExtkit>>
>;

export type AnyEventPart = EventPart<EventExtensionKit.Any>;

export type EventPartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof EventPart<EventExtensionKit.Any>>
>;

export type SessionParts<Extkits extends ExtensionKits.Any> =
  | ResponsePart<Extkits["tool"], Extkits["response"]>
  | MetricPart<Extkits["metric"]>
  | EventPart<Extkits["event"]>;

export type AnySessionParts = SessionParts<ExtensionKits.Any>;

const makeSessionParts = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  Schema.Union([
    ResponsePart<Extkits["tool"], Extkits["response"]>({
      tool: extkits.tool,
      response: extkits.response,
    }),
    MetricPart<Extkits["metric"]>({ metric: extkits.metric }),
    EventPart<Extkits["event"]>({ event: extkits.event }),
  ]);

export type SessionPartsSchema<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof makeSessionParts<Extkits>
>;

export const SessionParts: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => SessionPartsSchema<Extkits> = makeSessionParts;

export type SessionPartsEncoded = Schema.Codec.Encoded<SessionPartsSchema<ExtensionKits.Any>>;

export type SessionPartsDecodingServices<Extkits extends ExtensionKits.Any> =
  SessionPartsSchema<Extkits>["DecodingServices"];

export type SessionPartsEncodingServices<Extkits extends ExtensionKits.Any> =
  SessionPartsSchema<Extkits>["EncodingServices"];

export const SessionPartMetas = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]);

export type SessionPartMetas = Schema.Schema.Type<typeof SessionPartMetas>;

export type SessionPartMetasEncoded = Schema.Codec.Encoded<typeof SessionPartMetas>;

export const toMeta = <Extkits extends ExtensionKits.Any>(
  part: SessionParts<Extkits>,
): SessionPartMetas =>
  Match.valueTags(part, {
    Response: ({ response: _response, ...meta }) => meta,
    Metric: ({ metric: _metric, ...meta }) => meta,
    Event: ({ event: _event, ...meta }) => meta,
  });

export const PromptPart = EventPart({ event: EventExtensionKit.core });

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
    EventExtension.EventPrompt;

  return {
    prompt: (input: PromptPartInput) => {
      const { content, modelId, ...rest } = input;

      return PromptPart.make({
        ...rest,
        extTag: EventExtension.UserInput.tag,
        event: EventExtension.UserInput.event.make({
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
