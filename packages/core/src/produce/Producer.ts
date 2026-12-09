import { Array as Arr, Effect, Predicate, Queue, Schema, Sink, Stream, type Cause } from "effect";
import { validate as isUuid } from "uuid";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import type * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import type * as MetricExt from "#/MetricExt.ts";
import * as MetricProducerKit from "#/produce/MetricProducerKit.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as Session from "#/Session.ts";
import * as Toolkit from "#/Toolkit.ts";
import * as Trajectory from "#/Trajectory.ts";

export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

export type MetricMeta = Meta & Metric.MetricAttach;

// A uuid is case-insensitive, so parts record it lowercase and lookups compare it that way.
const canonicalMeta = (meta: MetricMeta | undefined): MetricMeta | undefined => {
  if (meta === undefined) return undefined;

  const canonical = { ...meta };

  if (canonical.uuid !== undefined) canonical.uuid = canonical.uuid.toLowerCase();

  if (canonical.attach !== undefined)
    canonical.attach = Arr.map(canonical.attach, (uuid) => uuid.toLowerCase());

  return canonical;
};

type ResponsePart<E extends Extkits.Any> = Session.ResponsePart<E["toolkit"], E["extraExtkit"]>;

type EventPart<E extends Extkits.Any> = Session.EventPart<E["eventExtkit"]>;

type MetricPart<E extends Extkits.Any> = Session.MetricPart<E["metricExtkit"]>;

type Declaration<E extends Extkits.Any> = Trajectory.SessionPart<E["extraExtkit"]>;

type ResponseExtra<E extends Extkits.Any> = ReturnType<
  typeof Session.ResponsePart<E["toolkit"], E["extraExtkit"]>
>["~type.make.in"]["extra"];

type SessionExtra<E extends Extkits.Any> = ReturnType<
  typeof Trajectory.SessionPart<E["extraExtkit"]>
>["~type.make.in"]["extra"];

// A caller may omit `extra` only when its schema accepts an empty object.
type ExtraInput<T> = {} extends T ? { readonly extra?: T } : { readonly extra: T };

const extraOf = <T>(extra: T | undefined): T =>
  // SAFETY: callers may omit `extra` only when its schema accepts an empty object.
  (extra ?? {}) as T;

export type ResponseInput<E extends Extkits.Any> = Pick<ResponsePart<E>, "response"> &
  ExtraInput<ResponseExtra<E>>;

export type EventInput<Ext extends EventExt.Any> = Pick<Event.UnknownEvent, "prompt" | "patch"> &
  Schema.Struct<{ readonly data: Ext["dataSchema"] }>["~type.make.in"];

// The fields a metric of `Ext` records for one of its two outcomes.
type OutcomeFields<
  Ext extends MetricExt.Any,
  Outcome extends "Success" | "Failure",
> = Outcome extends "Success"
  ? Metric.SuccessOf<Ext>["~type.make.in"]
  : Metric.FailureOf<Ext>["~type.make.in"];

export interface MetricWriter<Ext extends MetricExt.Any, E extends Extkits.Any> {
  readonly success: (
    fields: OutcomeFields<Ext, "Success">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<E>, ProduceError>;
  readonly failure: (
    fields: OutcomeFields<Ext, "Failure">,
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<E>, ProduceError>;
}

// A session states its name and description in its declaration, so a reader
// has them without decoding any part body.
type SessionOptions<E extends Extkits.Any> = ExtraInput<SessionExtra<E>> &
  Readonly<{
    readonly name?: string;
    readonly description?: string;
  }>;

type ForkOptions<E extends Extkits.Any> = SessionOptions<E> & { readonly from?: string };

type Args<T> = {} extends T ? [options?: T] : [options: T];

export interface SessionWriter<E extends Extkits.Any> {
  readonly sessionId: number;
  readonly declaration: Declaration<E>;
  readonly producePrompt: (
    input: Event.EventPrompt,
    meta?: Meta,
  ) => Effect.Effect<EventPart<E>, ProduceError>;
  readonly produceResponse: (
    input: ResponseInput<E>,
    meta?: Meta,
  ) => Effect.Effect<ResponsePart<E>, ProduceError>;
  readonly produceEvent: <Tag extends keyof E["eventExtkit"]["exts"] & string>(
    tag: Tag,
  ) => (
    input: EventInput<E["eventExtkit"]["exts"][Tag]>,
    meta?: Meta,
  ) => Effect.Effect<EventPart<E>, ProduceError>;
  readonly produceMetric: <Tag extends keyof E["metricExtkit"]["exts"] & string>(
    tag: Tag,
  ) => MetricWriter<E["metricExtkit"]["exts"][Tag], E>;
  readonly fork: (...args: Args<ForkOptions<E>>) => Effect.Effect<SessionWriter<E>, ProduceError>;
}

export interface Producer<E extends Extkits.Any> extends SessionWriter<E> {
  readonly end: Effect.Effect<boolean>;
  readonly stream: Stream.Stream<Trajectory.TrajectoryPart<E>, ProduceError>;
}

export const make = <E extends Extkits.Any>(
  extkits: E,
  ...[options]: Args<SessionOptions<E>>
): Effect.Effect<Producer<E>, ProduceError> =>
  Effect.gen(function* () {
    const queue = yield* Queue.unbounded<Trajectory.TrajectoryPart<E>, Cause.Done>();

    const declarationSchema = Trajectory.SessionPart<E["extraExtkit"]>(extkits.extraExtkit);
    const responsePartSchema = Session.ResponsePart<E["toolkit"], E["extraExtkit"]>(extkits);
    const eventPartSchema = Session.EventPart<E["eventExtkit"]>(extkits);
    const metricPartSchema = Session.MetricPart<E["metricExtkit"]>(extkits);

    // The main session declares the trajectory, so its declaration opens the stream.
    const main = yield* declarationSchema
      .makeEffect({
        session: Trajectory.MainSession.make({
          id: Trajectory.mainSessionId,
          name: options?.name,
          description: options?.description,
          toolkitPatch: Toolkit.toRepresentation(extkits.toolkit),
        }),
        extra: extraOf<SessionExtra<E>>(options?.extra),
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

    const write = <P extends Trajectory.TrajectoryPart<E>>(part: P, owner?: number) =>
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

    const writer = (sessionId: number, start: Declaration<E>): SessionWriter<E> => {
      // A fork that names no part continues the last part this writer wrote.
      let latest = start.uuid;

      const content = <P extends EventPart<E> | ResponsePart<E>>(part: P) =>
        write(part, sessionId).pipe(
          Effect.tap((written) =>
            Effect.sync(() => {
              latest = written.uuid;
            }),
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
              ...canonicalMeta(meta),
              sessionId,
              extTag: EventExt.UserInput.tag,
              event: Event.Event(EventExt.UserInput).make({ prompt }),
            }).pipe(Effect.mapError(ProduceError.invalidPart));

            return yield* content(part);
          }),
        produceResponse: (input, meta) =>
          Effect.gen(function* () {
            const part = yield* responsePartSchema
              .makeEffect({
                ...canonicalMeta(meta),
                sessionId,
                response: input.response,
                extra: extraOf<ResponseExtra<E>>(input.extra),
              })
              .pipe(Effect.mapError(ProduceError.invalidPart));

            return yield* content(part);
          }),
        produceEvent: <Tag extends keyof E["eventExtkit"]["exts"] & string>(tag: Tag) => {
          const ext = Object.hasOwn(extkits.eventExtkit.exts, tag)
            ? extkits.eventExtkit.exts[tag]
            : undefined;

          if (ext === undefined)
            return () => Effect.fail(ProduceError.invalidPart(`Unknown event '${tag}'`));

          const payloadSchema = Schema.Struct<{
            readonly data: E["eventExtkit"]["exts"][Tag]["dataSchema"];
          }>({ data: ext.dataSchema });

          return (input, meta) =>
            Effect.gen(function* () {
              const payload = yield* payloadSchema
                .makeEffect(input)
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* eventPartSchema
                .makeEffect({
                  ...canonicalMeta(meta),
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
          const ext = Object.hasOwn(extkits.metricExtkit.exts, tag)
            ? extkits.metricExtkit.exts[tag]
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
                .makeEffect({ ...canonicalMeta(meta), extTag: tag, metric })
                .pipe(Effect.mapError(ProduceError.invalidPart));

              return yield* write(part);
            });

          return {
            success: (fields, meta) => record("Success", fields, meta),
            failure: (fields, meta) => record("Failure", fields, meta),
          };
        },
        fork: (...[options]) =>
          Effect.gen(function* () {
            yield* ensureOpen();

            const from = (options?.from ?? latest).toLowerCase();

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
                extra: extraOf<SessionExtra<E>>(options?.extra),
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
      ...writer(Trajectory.mainSessionId, main),
      end: Queue.end(queue),
      stream: Stream.suspend(() => {
        if (claimed) return Stream.fail(ProduceError.streamConsumed());

        claimed = true;

        return Stream.fromQueue(queue).pipe(Stream.ensuring(Queue.shutdown(queue)));
      }),
    };
  });

export const asStream = <E extends Extkits.Any, R = never>(
  producer: Producer<E>,
  kit?: MetricProducerKit.MetricProducerKit<NoInfer<E>, R>,
): Trajectory.TrajectoryStream<E, ProduceError, R> => {
  if (
    kit === undefined ||
    (kit.registrations.length === 0 && kit.sessionRegistrations.length === 0)
  )
    return producer.stream;

  const metricPartSchema = Session.MetricPart<E["metricExtkit"]>(kit.extkits);

  return Stream.callback(
    (output) =>
      Effect.gen(function* () {
        const [first, rest] = yield* producer.stream.pipe(Stream.peel(Sink.take(1)));
        // The uuids already emitted, so an attachment only names a part a reader has.
        const published = new Set<string>();

        const emit = (part: Trajectory.TrajectoryPart<E>) =>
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

        yield* MetricProducerKit.run(kit)(parts).pipe(
          Stream.runForEach(({ attach, ...result }) =>
            Effect.gen(function* () {
              const missing = (attach ?? []).find((uuid) => !published.has(uuid.toLowerCase()));

              if (missing !== undefined) return yield* ProduceError.notFound(missing);

              const ext = Object.hasOwn(kit.extkits.metricExtkit.exts, result._tag)
                ? kit.extkits.metricExtkit.exts[result._tag]
                : undefined;

              if (ext === undefined)
                return yield* ProduceError.invalidPart(`Unknown metric '${result._tag}'`);

              const metric = yield* Metric.Metric(ext)
                .makeEffect(result)
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* metricPartSchema
                .makeEffect({ ...canonicalMeta({ attach }), extTag: result._tag, metric })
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
