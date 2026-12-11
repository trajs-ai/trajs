import { Effect, Predicate, Queue, Schema, Sink, Stream, type Cause } from "effect";
import { validate as isUuid } from "uuid";

import * as Event from "#/Event.ts";
import * as EventExtension from "#/EventExtension.ts";
import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as Metric from "#/Metric.ts";
import type * as MetricExtension from "#/MetricExtension.ts";
import * as MetricProducer from "#/produce/MetricProducer.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import * as Trajectory from "#/Trajectory.ts";

export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

export type MetricMeta = Meta & Metric.MetricAttach;

type ResponsePart<Extkits extends ExtensionKits.Any> = Session.ResponsePart<
  Extkits["toolkit"],
  Extkits["extraExtensionKit"]
>;

type EventPart<Extkits extends ExtensionKits.Any> = Session.EventPart<Extkits["eventExtensionKit"]>;

type MetricPart<Extkits extends ExtensionKits.Any> = Session.MetricPart<
  Extkits["metricExtensionKit"]
>;

type Declaration<Extkits extends ExtensionKits.Any> = Trajectory.SessionPart<
  Extkits["extraExtensionKit"]
>;

type ResponseExtra<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtensionKit"]>
>["~type.make.in"]["extra"];

type SessionExtra<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof Trajectory.SessionPart<Extkits["extraExtensionKit"]>
>["~type.make.in"]["extra"];

// A caller may omit `extra` only when its schema accepts an empty object.
type ExtraInput<Extra> = {} extends Extra ? { readonly extra?: Extra } : { readonly extra: Extra };

const extraOf = <Extra>(extra: Extra | undefined): Extra =>
  // SAFETY: callers may omit `extra` only when its schema accepts an empty object.
  (extra ?? {}) as Extra;

export type ResponseInput<Extkits extends ExtensionKits.Any> = Pick<
  ResponsePart<Extkits>,
  "response"
> &
  ExtraInput<ResponseExtra<Extkits>>;

export type EventInput<Ext extends EventExtension.Any> = Pick<
  Event.UnknownEvent,
  "prompt" | "patch"
> &
  Schema.Struct<{ readonly data: Ext["dataSchema"] }>["~type.make.in"];

// The fields a metric of `Ext` records for one of its two outcomes.
type OutcomeFields<
  Ext extends MetricExtension.Any,
  Outcome extends "Success" | "Failure",
> = Outcome extends "Success"
  ? Metric.SuccessOf<Ext>["~type.make.in"]
  : Metric.FailureOf<Ext>["~type.make.in"];

export interface MetricWriter<Ext extends MetricExtension.Any, Extkits extends ExtensionKits.Any> {
  readonly success: (
    fields: OutcomeFields<Ext, "Success">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<Extkits>, ProduceError>;
  readonly failure: (
    fields: OutcomeFields<Ext, "Failure">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<Extkits>, ProduceError>;
}

// A session states its name and description in its declaration, so a reader
// has them without decoding any part body.
type SessionOptions<Extkits extends ExtensionKits.Any> = ExtraInput<SessionExtra<Extkits>> &
  Readonly<{
    readonly name?: string;
    readonly description?: string;
  }>;

type ForkOptions<Extkits extends ExtensionKits.Any> = SessionOptions<Extkits> & {
  readonly from?: string;
};

type Args<Options> = {} extends Options ? [options?: Options] : [options: Options];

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
  readonly produceEvent: <Tag extends keyof Extkits["eventExtensionKit"]["exts"] & string>(
    tag: Tag,
  ) => (
    input: EventInput<Extkits["eventExtensionKit"]["exts"][Tag]>,
    meta?: Meta,
  ) => Effect.Effect<EventPart<Extkits>, ProduceError>;
  readonly produceMetric: <Tag extends keyof Extkits["metricExtensionKit"]["exts"] & string>(
    tag: Tag,
  ) => MetricWriter<Extkits["metricExtensionKit"]["exts"][Tag], Extkits>;
  readonly produce: (
    part: Session.SessionParts<Extkits>,
  ) => Effect.Effect<Session.SessionParts<Extkits>, ProduceError>;
  readonly fork: (
    ...args: Args<ForkOptions<Extkits>>
  ) => Effect.Effect<SessionWriter<Extkits>, ProduceError>;
}

export interface Producer<Extkits extends ExtensionKits.Any> extends SessionWriter<Extkits> {
  readonly extkits: Extkits;
  readonly end: Effect.Effect<boolean>;
  readonly stream: Stream.Stream<Trajectory.TrajectoryPart<Extkits>, ProduceError>;
}

export const make = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
  ...[options]: Args<SessionOptions<Extkits>>
): Effect.Effect<Producer<Extkits>, ProduceError> =>
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<Trajectory.TrajectoryPart<Extkits>, Cause.Done>();

    const declarationSchema = Trajectory.SessionPart<Extkits["extraExtensionKit"]>(
      extkits.extraExtensionKit,
    );

    const responsePartSchema = Session.ResponsePart<
      Extkits["toolkit"],
      Extkits["extraExtensionKit"]
    >(extkits);

    const eventPartSchema = Session.EventPart<Extkits["eventExtensionKit"]>(extkits);
    const metricPartSchema = Session.MetricPart<Extkits["metricExtensionKit"]>(extkits);

    // The main session declares the trajectory, so its declaration opens the stream.
    const main = yield* declarationSchema
      .makeEffect({
        session: Trajectory.MainSession.make({
          id: Trajectory.mainSessionId,
          name: options?.name,
          description: options?.description,
          toolkitPatch: Toolkit.toRepresentation(extkits.toolkit),
        }),
        extra: extraOf<SessionExtra<Extkits>>(options?.extra),
      })
      .pipe(Effect.mapError(ProduceError.invalidPart));

    yield* Queue.offer(queue, main);

    // A part belongs to the session that wrote it, and a metric belongs to none.
    const owners = new Map<string, number | undefined>([[main.uuid, Trajectory.mainSessionId]]);
    let nextId = Trajectory.mainSessionId + 1;
    let claimed = false;

    // A writer stops taking parts once the recording ends.
    const ensureOpen = (): Effect.Effect<void, ProduceError> =>
      Predicate.isTagged(queue.state, "Open") ? Effect.void : Effect.fail(ProduceError.ended());

    const write = <Part extends Trajectory.TrajectoryPart<Extkits>>(part: Part, owner?: number) =>
      Effect.gen(function* () {
        yield* ensureOpen();

        if (!isUuid(part.uuid) || owners.has(part.uuid))
          return yield* ProduceError.invalidPart(`Invalid or duplicate UUID '${part.uuid}'`);

        if (Predicate.isTagged(part, "Metric")) {
          const missing = (part.attach ?? []).find((uuid) => !owners.has(uuid));

          if (missing !== undefined) return yield* ProduceError.notFound(missing);
        }

        Queue.offerUnsafe(queue, part);
        owners.set(part.uuid, owner);

        return part;
      });

    const writer = (sessionId: number, start: Declaration<Extkits>): SessionWriter<Extkits> => {
      // A fork that names no part continues the last part this writer wrote.
      let latest = start.uuid;

      const content = <Part extends EventPart<Extkits> | ResponsePart<Extkits>>(part: Part) =>
        write(part, sessionId).pipe(
          Effect.tap((written) =>
            Effect.sync(() => {
              latest = written.uuid;
            }),
          ),
        );

      const produce = (part: Session.SessionParts<Extkits>) =>
        Predicate.isTagged(part, "Metric")
          ? write(part)
          : part.sessionId === sessionId
            ? content(part)
            : Effect.fail(
                ProduceError.invalidPart(
                  `Session '${sessionId}' cannot produce a part of session '${part.sessionId}'`,
                ),
              );

      return {
        sessionId,
        declaration: start,
        producePrompt: (input, meta) =>
          Effect.gen(function* () {
            const prompt = yield* Event.EventPrompt.makeEffect(input).pipe(
              Effect.mapError(ProduceError.invalidPart),
            );

            const part = yield* Session.PromptPart.makeEffect({
              ...meta,
              sessionId,
              extTag: EventExtension.UserInput.tag,
              event: Event.Event(EventExtension.UserInput).make({ prompt }),
            }).pipe(Effect.mapError(ProduceError.invalidPart));

            return yield* content(part);
          }),
        produceResponse: (input, meta) =>
          Effect.gen(function* () {
            const part = yield* responsePartSchema
              .makeEffect({
                ...meta,
                sessionId,
                response: input.response,
                extra: extraOf<ResponseExtra<Extkits>>(input.extra),
              })
              .pipe(Effect.mapError(ProduceError.invalidPart));

            return yield* content(part);
          }),
        produceEvent: <Tag extends keyof Extkits["eventExtensionKit"]["exts"] & string>(
          tag: Tag,
        ) => {
          const ext = Object.hasOwn(extkits.eventExtensionKit.exts, tag)
            ? extkits.eventExtensionKit.exts[tag]
            : undefined;

          if (ext === undefined)
            return () => Effect.fail(ProduceError.invalidPart(`Unknown event '${tag}'`));

          const payloadSchema = Schema.Struct<{
            readonly data: Extkits["eventExtensionKit"]["exts"][Tag]["dataSchema"];
          }>({ data: ext.dataSchema });

          return (input, meta) =>
            Effect.gen(function* () {
              const payload = yield* payloadSchema
                .makeEffect(input)
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* eventPartSchema
                .makeEffect({
                  ...meta,
                  sessionId,
                  extTag: tag,
                  event: {
                    ...input,
                    _tag: tag,
                    data: "data" in payload ? payload.data : undefined,
                  },
                })
                .pipe(Effect.mapError(ProduceError.invalidPart));

              return yield* content(part);
            });
        },
        produceMetric: (tag) => {
          const ext = Object.hasOwn(extkits.metricExtensionKit.exts, tag)
            ? extkits.metricExtensionKit.exts[tag]
            : undefined;

          if (ext === undefined) {
            const fail = () => Effect.fail(ProduceError.invalidPart(`Unknown metric '${tag}'`));

            return { success: fail, failure: fail };
          }

          const metricSchema = Metric.Metric(ext);

          const record = <Outcome extends "Success" | "Failure">(
            outcome: Outcome,
            fields: OutcomeFields<typeof ext, Outcome>,
            meta?: MetricMeta,
          ) =>
            Effect.gen(function* () {
              const metric = yield* metricSchema
                .makeEffect({ _tag: tag, data: { ...fields, _tag: outcome } })
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* metricPartSchema
                .makeEffect({ ...meta, extTag: tag, metric })
                .pipe(Effect.mapError(ProduceError.invalidPart));

              return yield* write(part);
            });

          return {
            success: (fields, meta) => record("Success", fields, meta),
            failure: (fields, meta) => record("Failure", fields, meta),
          };
        },
        produce,
        fork: (...[options]) =>
          Effect.gen(function* () {
            yield* ensureOpen();

            const from = options?.from ?? latest;

            if (owners.get(from) !== sessionId) return yield* ProduceError.notFound(from);

            const id = nextId++;

            const part = yield* declarationSchema
              .makeEffect({
                session: Trajectory.SubSession.make({
                  id,
                  fork: from,
                  name: options?.name,
                  description: options?.description,
                  toolkitPatch: {},
                }),
                extra: extraOf<SessionExtra<Extkits>>(options?.extra),
              })
              .pipe(
                Effect.mapError(ProduceError.invalidPart),
                Effect.flatMap((declaration) => write(declaration, id)),
              );

            return writer(id, part);
          }),
      };
    };

    return {
      extkits,
      ...writer(Trajectory.mainSessionId, main),
      end: Queue.end(queue),
      stream: Stream.suspend(() => {
        if (claimed) return Stream.fail(ProduceError.streamConsumed());

        claimed = true;

        return Stream.fromQueue(queue).pipe(Stream.ensuring(Queue.shutdown(queue)));
      }),
    };
  });

export const asStream = <Extkits extends ExtensionKits.Any>(
  producer: Producer<Extkits>,
  execute?: MetricProducer.MetricProducer<Extkits>,
): Trajectory.TrajectoryStream<Extkits, ProduceError> => {
  if (execute === undefined) return producer.stream;

  const metricPartSchema = Session.MetricPart<Extkits["metricExtensionKit"]>(producer.extkits);

  return Stream.callback(
    (output) =>
      Effect.gen(function* () {
        const [first, rest] = yield* producer.stream.pipe(Stream.peel(Sink.take(1)));
        // The uuids already emitted, so an attachment only names a part a reader has.
        const published = new Set<string>();

        const emit = (part: Trajectory.TrajectoryPart<Extkits>) =>
          Effect.gen(function* () {
            if (published.has(part.uuid))
              return yield* ProduceError.invalidPart(`Duplicate UUID '${part.uuid}'`);

            published.add(part.uuid);
            yield* Queue.offer(output, part);
          });

        // A metric producer can emit before it reads its input, so the declaration goes first.
        yield* Effect.forEach(first, emit, { discard: true });

        const parts = Stream.fromArray(first).pipe(
          Stream.concat(rest.pipe(Stream.tap(emit))),
          Stream.filter((part) => !Predicate.isTagged(part, "Metric")),
        );

        yield* execute(parts).pipe(
          Stream.runForEach(({ attach, ...result }) =>
            Effect.gen(function* () {
              const missing = (attach ?? []).find((uuid) => !published.has(uuid));

              if (missing !== undefined) return yield* ProduceError.notFound(missing);

              const exts = producer.extkits.metricExtensionKit.exts;
              const ext = Object.hasOwn(exts, result._tag) ? exts[result._tag] : undefined;

              if (ext === undefined)
                return yield* ProduceError.invalidPart(`Unknown metric '${result._tag}'`);

              const metric = yield* Metric.Metric(ext)
                .makeEffect(result)
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* metricPartSchema
                .makeEffect({ attach, extTag: result._tag, metric })
                .pipe(Effect.mapError(ProduceError.invalidPart));

              yield* emit(part);
            }),
          ),
        );

        yield* Queue.end(output);
      }),
    { bufferSize: 16 },
  );
};
