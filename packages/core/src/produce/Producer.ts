import { Array as Arr, Effect, Predicate, Queue, Schema, Sink, Stream, type Cause } from "effect";
import { validate as isUuid } from "uuid";

import type * as Event from "#/Event.ts";
import type * as EventExt from "#/EventExt.ts";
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

const canonicalMeta = (meta: MetricMeta | undefined): MetricMeta | undefined => {
  if (!meta) return meta;

  const normalized = Predicate.isString(meta.uuid)
    ? { ...meta, uuid: meta.uuid.toLowerCase() }
    : meta;

  if (meta.attach)
    return { ...normalized, attach: Arr.map(meta.attach, (uuid) => uuid.toLowerCase()) };

  return normalized;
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

type ExtraInput<T> = {} extends T ? { readonly extra?: T } : { readonly extra: T };

const extraOf = <T>(extra: T | undefined): T =>
  // SAFETY: callers may omit `extra` only when its schema accepts an empty object.
  (extra ?? {}) as T;

export type ResponseInput<E extends Extkits.Any> = Pick<ResponsePart<E>, "response"> &
  ExtraInput<ResponseExtra<E>>;

export type EventInput<Ext extends EventExt.Any> = Pick<Event.UnknownEvent, "prompt" | "patch"> &
  Schema.Struct<{ readonly data: Ext["dataSchema"] }>["~type.make.in"];

export interface MetricWriter<Ext extends MetricExt.Any, E extends Extkits.Any> {
  readonly success: (
    fields: Metric.SuccessOf<Ext>["~type.make.in"],
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<E>, ProduceError>;
  readonly failure: (
    fields: Metric.FailureOf<Ext>["~type.make.in"],
    meta?: MetricMeta,
  ) => Effect.Effect<MetricPart<E>, ProduceError>;
}

type SessionOptions<E extends Extkits.Any> = ExtraInput<SessionExtra<E>>;

type Args<T> = {} extends T ? [options?: T] : [options: T];

export interface SessionWriter<E extends Extkits.Any> {
  readonly sessionId: number;
  readonly declaration: Declaration<E>;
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
  readonly fork: (
    ...args: Args<SessionOptions<E> & { readonly from?: string }>
  ) => Effect.Effect<SessionWriter<E>, ProduceError>;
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
    const declaration = Trajectory.SessionPart<E["extraExtkit"]>(extkits.extraExtkit);
    const response = Session.ResponsePart<E["toolkit"], E["extraExtkit"]>(extkits);
    const event = Session.EventPart<E["eventExtkit"]>(extkits);
    const metric = Session.MetricPart<E["metricExtkit"]>(extkits);

    const main = yield* declaration
      .makeEffect({
        session: Trajectory.MainSession.make({
          id: Trajectory.mainSessionId,
          toolkitPatch: Toolkit.toRepresentation(extkits.toolkit),
        }),
        extra: extraOf<SessionExtra<E>>(options?.extra),
      })
      .pipe(Effect.mapError(ProduceError.invalidPart));

    yield* Queue.offer(queue, main);

    const owners = new Map<string, number | undefined>([[main.uuid, Trajectory.mainSessionId]]);
    let nextId = Trajectory.mainSessionId + 1;
    let claimed = false;

    const write = <P extends Trajectory.TrajectoryPart<E>>(
      part: P,
      owner?: number,
      onWrite?: () => void,
    ) =>
      Effect.suspend(() => {
        if (!Predicate.isTagged(queue.state, "Open")) return Effect.fail(ProduceError.ended());

        if (!isUuid(part.uuid) || owners.has(part.uuid))
          return Effect.fail(ProduceError.invalidPart(`Invalid or duplicate UUID '${part.uuid}'`));

        if (Predicate.isTagged(part, "Metric")) {
          for (const uuid of part.attach ?? []) {
            if (!owners.has(uuid)) return Effect.fail(ProduceError.notFound(uuid));
          }
        }

        Queue.offerUnsafe(queue, part);
        owners.set(part.uuid, owner);
        onWrite?.();

        return Effect.succeed(part);
      });

    const writer = (sessionId: number, start: Declaration<E>): SessionWriter<E> => {
      let latest = start.uuid;

      const content = <P extends EventPart<E> | ResponsePart<E>>(part: P) =>
        write(part, sessionId, () => {
          latest = part.uuid;
        });

      return {
        sessionId,
        declaration: start,
        produceResponse: (input, meta) =>
          response
            .makeEffect({
              ...canonicalMeta(meta),
              sessionId,
              response: input.response,
              extra: extraOf<ResponseExtra<E>>(input.extra),
            })
            .pipe(Effect.mapError(ProduceError.invalidPart), Effect.flatMap(content)),
        produceEvent: <Tag extends keyof E["eventExtkit"]["exts"] & string>(tag: Tag) => {
          const ext = extkits.eventExtkit.exts[tag];

          if (!Object.hasOwn(extkits.eventExtkit.exts, tag))
            return () => Effect.fail(ProduceError.invalidPart(`Unknown event '${tag}'`));

          const payload = Schema.Struct<{
            readonly data: E["eventExtkit"]["exts"][Tag]["dataSchema"];
          }>({ data: ext.dataSchema });

          return (input, meta) =>
            payload.makeEffect(input).pipe(
              Effect.flatMap((payload) =>
                event.makeEffect({
                  ...canonicalMeta(meta),
                  sessionId,
                  extTag: tag,
                  event: {
                    ...input,
                    _tag: tag,
                    data: "data" in payload ? payload.data : undefined,
                  },
                }),
              ),
              Effect.mapError(ProduceError.invalidPart),
              Effect.flatMap(content),
            );
        },
        produceMetric: (tag) => {
          const ext = extkits.metricExtkit.exts[tag];

          if (!Object.hasOwn(extkits.metricExtkit.exts, tag)) {
            const fail = () => Effect.fail(ProduceError.invalidPart(`Unknown metric '${tag}'`));

            return { success: fail, failure: fail };
          }

          const schema = Metric.Metric(ext);

          const record = (
            outcome: "Success" | "Failure",
            fields: Metric.SuccessOf<typeof ext>["Type"],
            meta?: MetricMeta,
          ) =>
            schema.makeEffect({ _tag: tag, data: { ...fields, _tag: outcome } }).pipe(
              Effect.flatMap((value) =>
                metric.makeEffect({ ...canonicalMeta(meta), extTag: tag, metric: value }),
              ),
              Effect.mapError(ProduceError.invalidPart),
              Effect.flatMap((part) => write(part)),
            );

          return {
            success: (fields, meta) => record("Success", fields, meta),
            failure: (fields, meta) => record("Failure", fields, meta),
          };
        },
        fork: (...[options]) =>
          Effect.suspend(() => {
            if (!Predicate.isTagged(queue.state, "Open")) return Effect.fail(ProduceError.ended());
            const from = (options?.from ?? latest).toLowerCase();

            if (owners.get(from) !== sessionId) return Effect.fail(ProduceError.notFound(from));
            const id = nextId++;

            return declaration
              .makeEffect({
                session: Trajectory.SubSession.make({ id, fork: from, toolkitPatch: {} }),
                extra: extraOf<SessionExtra<E>>(options?.extra),
              })
              .pipe(
                Effect.mapError(ProduceError.invalidPart),
                Effect.flatMap((part) => write(part, id)),
                Effect.map((part) => writer(id, part)),
              );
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
  if (!kit || (kit.registrations.length === 0 && kit.sessionRegistrations.length === 0))
    return producer.stream;
  const schema = Session.MetricPart<E["metricExtkit"]>(kit.extkits);

  return Stream.callback(
    (output) =>
      Effect.gen(function* () {
        const [first, rest] = yield* producer.stream.pipe(Stream.peel(Sink.take(1)));
        const emitted = new Set<string>();

        const emit = (part: Trajectory.TrajectoryPart<E>) =>
          Effect.suspend(() => {
            if (emitted.has(part.uuid))
              return Effect.fail(ProduceError.invalidPart(`Duplicate UUID '${part.uuid}'`));
            emitted.add(part.uuid);

            return Queue.offer(output, part);
          });

        // Publish the declaration before a metric producer can emit independently of its input.
        yield* Effect.forEach(first, emit, { discard: true });

        const input = Stream.fromArray(first).pipe(
          Stream.concat(rest.pipe(Stream.tap(emit))),
          Stream.filter((part) => !Predicate.isTagged(part, "Metric")),
        );

        yield* MetricProducerKit.run(kit)(input).pipe(
          Stream.runForEach(({ attach, ...result }) =>
            Effect.gen(function* () {
              for (const uuid of attach ?? []) {
                if (!emitted.has(uuid.toLowerCase())) return yield* ProduceError.notFound(uuid);
              }

              const ext = kit.extkits.metricExtkit.exts[result._tag];

              if (!Object.hasOwn(kit.extkits.metricExtkit.exts, result._tag))
                return yield* ProduceError.invalidPart(`Unknown metric '${result._tag}'`);

              const metric = yield* Metric.Metric(ext)
                .makeEffect(result)
                .pipe(Effect.mapError(ProduceError.invalidPart));

              const part = yield* schema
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
