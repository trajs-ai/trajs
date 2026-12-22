import { Effect, Match, Schema, Sink, Stream } from "effect";
import { dual } from "effect/Function";

import * as EventExtension from "#/EventExtension.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";
import * as Extra from "#/internal/extra.ts";
import { advance } from "#/internal/prompt.ts";
import { TimestampString, Uuid, UuidFromByte } from "#/internal/schema.ts";
import * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Prompt from "#/Prompt.ts";
import * as Response from "#/Response.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import * as Toolkit from "#/Toolkit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export const mainSessionId = 0;

type Mode = "Type" | "Encoded";

type ExtensionsOf<Kit extends SessionExtensionKit.Any, M extends Mode> = {
  readonly [Ext in Kit["exts"][number] as Ext["tag"]]?: M extends "Type"
    ? Schema.Schema.Type<Ext["session"]>
    : Schema.Codec.Encoded<Ext["session"]>;
};

type WithExtensions<
  Session_,
  Kit extends SessionExtensionKit.Any,
  M extends Mode,
> = Session_ extends unknown
  ? Session_ & {
      readonly extensions?: ExtensionsOf<Kit, M>;
    }
  : never;

type ExtensionServices<
  Kit extends SessionExtensionKit.Any,
  Services extends "DecodingServices" | "EncodingServices",
> = {
  [Ext in Kit["exts"][number] as Ext["tag"]]: Ext["session"][Services];
}[Kit["exts"][number]["tag"]];

const SessionFields = {
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
};

const MainSessionBase = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  ...SessionFields,
});

const SubSessionBase = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  ...SessionFields,
});

const extensionSchemas = (kit: SessionExtensionKit.Any) => {
  const fields: Record<string, Schema.Top> = {};

  for (const extension of kit.exts) {
    fields[extension.tag] = Schema.optional(extension.session);
  }

  return Schema.Struct(fields);
};

const withExtensions = <Schema_ extends Schema.Struct<Schema.Struct.Fields>>(
  schema: Schema_,
  extensions: Schema.Top,
) => schema.pipe(Schema.fieldsAssign({ extensions: Schema.optional(extensions) }));

export const MainSession = <Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty>(
  extensions?: Extkit,
) => {
  const kit = extensions ?? SessionExtensionKit.empty;
  const schema: Schema.Top = withExtensions(MainSessionBase, extensionSchemas(kit));

  // SAFETY: the session schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    WithExtensions<Schema.Schema.Type<typeof MainSessionBase>, Extkit, "Type">,
    WithExtensions<Schema.Codec.Encoded<typeof MainSessionBase>, Extkit, "Encoded">,
    ExtensionServices<Extkit, "DecodingServices">,
    ExtensionServices<Extkit, "EncodingServices">
  >;
};

export type MainSession<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Schema.Type<ReturnType<typeof MainSession<Extkit>>>;

export type MainSessionEncoded<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Codec.Encoded<ReturnType<typeof MainSession<Extkit>>>;

export const SubSession = <Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty>(
  extensions?: Extkit,
) => {
  const kit = extensions ?? SessionExtensionKit.empty;
  const schema: Schema.Top = withExtensions(SubSessionBase, extensionSchemas(kit));

  // SAFETY: the session schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    WithExtensions<Schema.Schema.Type<typeof SubSessionBase>, Extkit, "Type">,
    WithExtensions<Schema.Codec.Encoded<typeof SubSessionBase>, Extkit, "Encoded">,
    ExtensionServices<Extkit, "DecodingServices">,
    ExtensionServices<Extkit, "EncodingServices">
  >;
};

export type SubSession<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Schema.Type<ReturnType<typeof SubSession<Extkit>>>;

export type SubSessionEncoded<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Codec.Encoded<ReturnType<typeof SubSession<Extkit>>>;

export const ResumeSession = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;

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

export const ResponsePartBody = <
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtensionKit.Any,
>({
  toolkit,
  extra,
}: {
  toolkit: Toolkit;
  extra: ExtraExtkit;
}) =>
  Schema.Struct({
    response: Response.Response<Toolkit>({ toolkit }),
    extra: Extra.fields(extra, "response"),
  });

export type ResponsePartBody<
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtensionKit.Any,
> = Schema.Schema.Type<ReturnType<typeof ResponsePartBody<Toolkit, ExtraExtkit>>>;

export type ResponsePartBodyEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePartBody<Toolkit.Any, ExtraExtensionKit.Any>>
>;

export const ResponsePart = <
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtensionKit.Any,
>({
  toolkit,
  extra,
}: {
  toolkit: Toolkit;
  extra: ExtraExtkit;
}) =>
  Schema.Struct({
    ...ResponsePartMeta.fields,
    ...ResponsePartBody({ toolkit, extra }).fields,
  });

export type ResponsePart<
  Toolkit extends Toolkit.Any,
  ExtraExtkit extends ExtraExtensionKit.Any,
> = Schema.Schema.Type<ReturnType<typeof ResponsePart<Toolkit, ExtraExtkit>>>;

export type AnyResponsePart = ResponsePart<Toolkit.Any, ExtraExtensionKit.Any>;

export type ResponsePartEncoded = Schema.Codec.Encoded<
  ReturnType<typeof ResponsePart<Toolkit.Any, ExtraExtensionKit.Any>>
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
  | ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>
  | MetricPart<Extkits["metric"]>
  | EventPart<Extkits["event"]>;

export type AnySessionParts = SessionParts<ExtensionKits.Any>;

const makeSessionParts = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  Schema.Union([
    ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
      toolkit: ToolExtensionKit.toToolkit(extkits.tool),
      extra: extkits.extra,
    }),
    MetricPart<Extkits["metric"]>({ metric: extkits.metric }),
    EventPart<Extkits["event"]>({ event: extkits.event }),
  ]);

export const SessionParts: <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
) => Schema.Schema<SessionParts<Extkits>> &
  Omit<ReturnType<typeof makeSessionParts<Extkits>>, "Type"> = makeSessionParts;

export type SessionPartsEncoded = Schema.Codec.Encoded<
  ReturnType<typeof SessionParts<ExtensionKits.Any>>
>;

export const SessionPartMetas = Schema.Union([ResponsePartMeta, MetricPartMeta, EventPartMeta]);

export type SessionPartMetas = Schema.Schema.Type<typeof SessionPartMetas>;

export type SessionPartMetasEncoded = Schema.Codec.Encoded<typeof SessionPartMetas>;

export const toMeta = (part: AnySessionParts): SessionPartMetas =>
  Match.valueTags(part, {
    Response: ({ response: _response, extra: _extra, ...meta }) => meta,
    Metric: ({ metric: _metric, ...meta }) => meta,
    Event: ({ event: _event, ...meta }) => meta,
  });

export const PromptPart = EventPart({ event: EventExtensionKit.core });

export const parts = <Extkits extends ExtensionKits.Any>(extkits: Extkits) => {
  const respSchema = ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
    toolkit: ToolExtensionKit.toToolkit(extkits.tool),
    extra: extkits.extra,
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
