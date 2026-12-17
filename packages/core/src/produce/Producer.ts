import {
  Effect,
  Predicate,
  Queue,
  Schema,
  Semaphore,
  Sink,
  Stream,
  type Cause,
  type SchemaIssue,
} from "effect";
import { validate as isUuid } from "uuid";

import * as Event from "#/Event.ts";
import * as EventExtension from "#/EventExtension.ts";
import type * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import type * as Metric from "#/Metric.ts";
import type * as MetricExtension from "#/MetricExtension.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as MetricProducerKit from "#/produce/MetricProducerKit.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as Session from "#/Session.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

export type MetricMeta = Meta & Metric.MetricAttach;

type ResponsePart<Extkits extends ExtensionKits.Any> = Session.ResponsePart<
  ExtensionKits.ToolkitOf<Extkits>,
  Extkits["extra"]
>;

type EventPart<Extkits extends ExtensionKits.Any> = Session.EventPart<Extkits["event"]>;

type MetricPart<Extkits extends ExtensionKits.Any> = Session.MetricPart<Extkits["metric"]>;

type Declaration<Extkits extends ExtensionKits.Any> = Trajectory.SessionPart<Extkits["extra"]>;

export type ResponseInput<Extkits extends ExtensionKits.Any> = Pick<
  ResponsePart<Extkits>,
  "response"
> & {
  readonly extra?: ReturnType<
    typeof Session.ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>
  >["~type.make.in"]["extra"];
};

export type EventInput<Ext extends EventExtension.Any> = Pick<
  Event.UnknownEvent,
  "prompt" | "patch"
> &
  Schema.Struct.MakeIn<{ readonly data: Ext["dataSchema"] }>;

export interface MetricWriter<Ext extends MetricExtension.Any, Extkits extends ExtensionKits.Any> {
  readonly success: (
    fields: Omit<Metric.SuccessOf<Ext>["~type.make.in"], "_tag">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<Extkits>, ProduceError>;
  readonly failure: (
    fields: Omit<Metric.FailureOf<Ext>["~type.make.in"], "_tag">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<Extkits>, ProduceError>;
}

interface SessionOptions<Extkits extends ExtensionKits.Any> {
  readonly extra?: ReturnType<
    typeof Trajectory.SessionPart<Extkits["extra"]>
  >["~type.make.in"]["extra"];
  readonly name?: string;
  readonly description?: string;
}

type ForkOptions<Extkits extends ExtensionKits.Any> = SessionOptions<Extkits> & {
  readonly from?: string;
};

export interface SessionWriter<Extkits extends ExtensionKits.Any> {
  readonly sessionId: number;
  readonly declaration: Declaration<Extkits>;
  readonly producePrompt: (
    input: Event.EventPrompt,
    meta?: Meta,
  ) => Effect.Effect<EventPart<Extkits>, ProduceError>;
  readonly produceResponse: (
    input: ResponseInput<Extkits>,
    meta?: Meta,
  ) => Effect.Effect<ResponsePart<Extkits>, ProduceError>;
  readonly produceEvent: <Tag extends EventExtensionKit.Tags<Extkits["event"]> & string>(
    tag: Tag,
  ) => (
    input: EventInput<EventExtensionKit.ExtensionOfTag<Extkits["event"], Tag>>,
    meta?: Meta,
  ) => Effect.Effect<EventPart<Extkits>, ProduceError>;
  readonly produceMetric: <Tag extends MetricExtensionKit.Tags<Extkits["metric"]> & string>(
    tag: Tag,
  ) => MetricWriter<MetricExtensionKit.ExtensionOfTag<Extkits["metric"], Tag>, Extkits>;
  readonly produce: (
    part: Session.SessionParts<Extkits>,
  ) => Effect.Effect<Session.SessionParts<Extkits>, ProduceError>;
  readonly fork: (
    options?: ForkOptions<Extkits>,
  ) => Effect.Effect<SessionWriter<Extkits>, ProduceError>;
}

export interface Producer<Extkits extends ExtensionKits.Any> extends SessionWriter<Extkits> {
  readonly extkits: Extkits;
  readonly end: Effect.Effect<boolean>;
  readonly stream: Effect.Effect<
    Stream.Stream<Trajectory.TrajectoryPart<Extkits>, ProduceError>,
    ProduceError
  >;
}

const capacity = 16;

type MetricPartSchema<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof Session.MetricPart<Extkits["metric"]>
>;

const metricSchemaOf = <Extkits extends ExtensionKits.Any>(extkits: Extkits) => ({
  schema: Session.MetricPart<Extkits["metric"]>({ metric: extkits.metric }),
  tags: new Set<string>(extkits.metric.exts.map((extension) => extension.tag)),
});

const eventTagsOf = <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  new Set<string>(extkits.event.exts.map((extension) => extension.tag));

const makeMetricPart = <Extkits extends ExtensionKits.Any>(
  schema: MetricPartSchema<Extkits>,
  tags: ReadonlySet<string>,
) =>
  Effect.fnUntraced(function* (tag: string, data: Metric.Any["data"], meta?: MetricMeta) {
    if (!tags.has(tag)) return yield* ProduceError.invalidPart(`Unknown metric '${tag}'`);

    return yield* schema
      .makeEffect({ ...meta, extTag: tag, metric: { _tag: tag, data } })
      .pipe(Effect.mapError(ProduceError.invalidPart));
  });

export const make = Effect.fnUntraced(function* <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  options?: SessionOptions<Extkits>,
): Effect.fn.Return<Producer<Extkits>, ProduceError> {
  const queue = yield* Queue.bounded<Trajectory.TrajectoryPart<Extkits>, Cause.Done>(capacity);
  const lock = yield* Semaphore.make(1);

  const serialized = <A>(effect: Effect.Effect<A, ProduceError>) =>
    Effect.suspend(() =>
      Predicate.isTagged(queue.state, "Open") ? effect : Effect.fail(ProduceError.ended()),
    ).pipe(Semaphore.withPermit(lock));

  const owners = new Map<string, number | undefined>();
  let nextId = Trajectory.mainSessionId + 1;

  const toolkit = ToolExtensionKit.toToolkit(extkits.tool);
  const toolkitRepresentation = ToolExtensionKit.toRepresentation(extkits.tool);

  const declarationSchema = Trajectory.SessionPart<Extkits["extra"]>(extkits.extra);

  const responseSchema = Session.ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>({
    toolkit,
    extra: extkits.extra,
  });

  const eventSchema = Session.EventPart<Extkits["event"]>({ event: extkits.event });
  const promptSchema = Session.PromptPart;
  const userInput = EventExtension.UserInput;
  const eventTags = eventTagsOf(extkits);
  const { schema: metricSchema, tags: metricTags } = metricSchemaOf(extkits);
  const metricPart = makeMetricPart<Extkits>(metricSchema, metricTags);

  const append = Effect.fnUntraced(function* (part: Trajectory.TrajectoryPart<Extkits>) {
    if (!isUuid(part.uuid) || owners.has(part.uuid))
      return yield* ProduceError.invalidPart(`Invalid or duplicate UUID '${part.uuid}'`);

    if (Predicate.isTagged(part, "Metric")) {
      const missing = Attach.firstMissing(part.attach, (uuid) => owners.get(uuid) !== undefined);

      if (missing !== undefined) return yield* ProduceError.notFound(missing);
    }

    if (!(yield* Queue.offer(queue, part))) return yield* ProduceError.ended();

    owners.set(part.uuid, Attach.isContent(part) ? part.sessionId : undefined);
  });

  const declare = Effect.fnUntraced(
    function* (options: SessionOptions<Extkits> | undefined, from?: string) {
      const { name, description, extra } = options ?? {};

      const session =
        from === undefined
          ? yield* Trajectory.MainSession.makeEffect({
              id: Trajectory.mainSessionId,
              name,
              description,
            })
          : yield* Trajectory.SubSession.makeEffect({ id: nextId, fork: from, name, description });

      return yield* declarationSchema.makeEffect({
        session,
        toolkitPatch: from === undefined ? toolkitRepresentation : undefined,
        extra,
      });
    },
    (effect) => effect.pipe(Effect.mapError(ProduceError.invalidPart), Effect.tap(append)),
  );

  const writer = (declaration: Declaration<Extkits>): SessionWriter<Extkits> => {
    const sessionId = declaration.session.id;
    let latest: string | undefined;

    const produce = Effect.fnUntraced(function* (part: Session.SessionParts<Extkits>) {
      const isContent = Attach.isContent(part);

      if (isContent && part.sessionId !== sessionId)
        return yield* ProduceError.invalidPart(
          `Session '${sessionId}' cannot produce a part of session '${part.sessionId}'`,
        );

      yield* append(part);

      if (isContent) latest = part.uuid;

      return part;
    }, serialized);

    const record = <Part extends Session.SessionParts<Extkits>>(
      part: Effect.Effect<Part, SchemaIssue.Issue>,
    ) => part.pipe(Effect.mapError(ProduceError.invalidPart), Effect.tap(produce));

    return {
      sessionId,
      declaration,
      produce,
      producePrompt: Effect.fnUntraced(function* (input: Event.EventPrompt, meta?: Meta) {
        const prompt = yield* Event.EventPrompt.makeEffect(input);

        return yield* promptSchema.makeEffect({
          ...meta,
          sessionId,
          extTag: userInput.tag,
          event: userInput.make({ prompt, data: {} }),
        });
      }, record),
      produceResponse: (input, meta) =>
        responseSchema
          .makeEffect({ ...meta, sessionId, response: input.response, extra: input.extra })
          .pipe(record),
      produceEvent: (tag) => {
        if (!eventTags.has(tag))
          return () => Effect.fail(ProduceError.invalidPart(`Unknown event '${tag}'`));

        return (input, meta) =>
          eventSchema
            .makeEffect({ ...meta, sessionId, extTag: tag, event: { ...input, _tag: tag } })
            .pipe(record);
      },
      produceMetric: (tag) => {
        const write = (
          outcome: "Success" | "Failure",
          fields: Omit<Metric.Any["data"], "_tag">,
          meta?: MetricMeta,
        ) => metricPart(tag, { ...fields, _tag: outcome }, meta).pipe(Effect.tap(produce));

        return {
          success: (fields, meta) => write("Success", fields, meta),
          failure: (fields, meta) => write("Failure", fields, meta),
        };
      },
      fork: Effect.fnUntraced(function* (options?: ForkOptions<Extkits>) {
        const from = options?.from ?? latest;

        if (from === undefined)
          return yield* ProduceError.invalidPart(`Session '${sessionId}' has no content to fork`);

        if (owners.get(from) !== sessionId) return yield* ProduceError.notFound(from);

        const fork = yield* declare(options, from);

        nextId++;

        return writer(fork);
      }, serialized),
    };
  };

  const main = yield* declare(options);
  let claimed = false;

  const stream = Effect.suspend(() => {
    if (claimed) return Effect.fail(ProduceError.streamConsumed());

    claimed = true;

    return Effect.succeed(Stream.fromQueue(queue).pipe(Stream.ensuring(Queue.shutdown(queue))));
  });

  return {
    ...writer(main),
    extkits,
    end: Queue.end(queue),
    stream,
  };
});

interface UnknownSessionWriter {
  readonly sessionId: number;
  readonly declaration: Declaration<ExtensionKits.Empty>;
  readonly produce: <Part>(
    part: Part,
  ) => Effect.Effect<Part & Session.SessionParts<ExtensionKits.Empty>, ProduceError>;
  readonly fork: (
    options?: ForkOptions<ExtensionKits.Empty>,
  ) => Effect.Effect<UnknownSessionWriter, ProduceError>;
}

type UnknownProducer = UnknownSessionWriter & Pick<Producer<ExtensionKits.Empty>, "end" | "stream">;

const isSessionPart = Schema.is(Session.SessionParts(ExtensionKits.empty));

const unknownWriter = (writer: SessionWriter<ExtensionKits.Empty>): UnknownSessionWriter => ({
  sessionId: writer.sessionId,
  declaration: writer.declaration,
  produce: Effect.fnUntraced(function* <Part>(part: Part) {
    if (!isSessionPart(part))
      return yield* ProduceError.invalidPart("Expected an Event, Response or Metric part");

    yield* writer.produce(part);

    return part;
  }),
  fork: (options) => writer.fork(options).pipe(Effect.map(unknownWriter)),
});

export const makeUnknown = (
  options?: SessionOptions<ExtensionKits.Empty>,
): Effect.Effect<UnknownProducer, ProduceError> =>
  make(ExtensionKits.empty, options).pipe(
    Effect.map((producer) => ({
      ...unknownWriter(producer),
      end: producer.end,
      stream: producer.stream,
    })),
  );

const withMetrics = <Extkits extends ExtensionKits.Any>(
  schema: MetricPartSchema<Extkits>,
  tags: ReadonlySet<string>,
  stream: Stream.Stream<Trajectory.TrajectoryPart<Extkits>, ProduceError>,
  execute: MetricProducerKit.MetricProducer<Extkits["metric"]>,
): Trajectory.TrajectoryStream<Extkits, ProduceError> => {
  type Part = Trajectory.TrajectoryPart<Extkits>;

  return Stream.callback<Part, ProduceError | TrajectoryError>(
    Effect.fnUntraced(function* (output) {
      const input = yield* Queue.bounded<Part, Cause.Done>(capacity);
      const content = new Set<string>();
      const metricPart = makeMetricPart<Extkits>(schema, tags);
      const publish = (parts: ReadonlyArray<Part>) => Queue.offerAll(output, parts);

      const [first, rest] = yield* stream.pipe(
        Stream.mapArrayEffect(
          Effect.fnUntraced(function* (parts) {
            yield* publish(parts);

            for (const part of parts) {
              if (Attach.isContent(part)) content.add(part.uuid);
            }

            return parts;
          }),
        ),
        Stream.filter((part) => !Predicate.isTagged(part, "Metric")),
        Stream.peel(Sink.take(1)),
      );

      const forward = rest.pipe(Stream.run(Sink.fromQueue(input)));

      const metrics = Stream.fromQueue(input).pipe(
        Stream.prepend(first),
        execute,
        Stream.mapEffect(({ _tag, data, attach }) => {
          const missing = Attach.firstMissing(attach, (uuid) => content.has(uuid));

          return missing === undefined
            ? metricPart(_tag, data, { attach })
            : Effect.fail(ProduceError.notFound(missing));
        }),
        Stream.runForEachArray(publish),
        Effect.ensuring(Queue.shutdown(input)),
      );

      yield* Effect.all([forward, metrics], { concurrency: 2 }).pipe(Queue.into(output));
    }),
    { bufferSize: capacity },
  );
};

export const asStream = <Extkits extends ExtensionKits.Any>(
  producer: Producer<Extkits>,
  execute: MetricProducerKit.MetricProducer<Extkits["metric"]>,
): Effect.Effect<Trajectory.TrajectoryStream<Extkits, ProduceError>, ProduceError> =>
  producer.stream.pipe(
    Effect.map((stream) => {
      const { schema, tags } = metricSchemaOf(producer.extkits);

      return withMetrics(schema, tags, stream, execute);
    }),
  );
