import { Context, Effect, Effectable, Layer, Stream } from "effect";
import type * as Types from "effect/Types";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import * as MetricProducer from "./MetricProducer.ts";
import type { ProduceError } from "./ProduceError.ts";

// Keyed by the tag a producer derives. Entries state `any` requirement because one
// record can hold producers needing different services; `Requirements` unions them.
export type Producers<Extkits extends ExtensionKits.Any> = {
  readonly [Tag in MetricExtensionKit.Tags<Extkits["metric"]>]?: ReadonlyArray<
    MetricProducer.MetricProducerOf<
      Extkits,
      MetricExtensionKit.Extensions<Extkits["metric"]>[Tag],
      any
    >
  >;
};

export type SessionProducers<Extkits extends ExtensionKits.Any> = {
  readonly [Tag in MetricExtensionKit.Tags<Extkits["metric"]>]?: ReadonlyArray<
    MetricProducer.SessionMetricProducerOf<
      Extkits,
      MetricExtensionKit.Extensions<Extkits["metric"]>[Tag],
      any
    >
  >;
};

// The union of what the producers in a record need, read off what each returns.
export type Requirements<Records> =
  Records[keyof Records] extends ReadonlyArray<infer Producer>
    ? Producer extends (...args: never) => Stream.Stream<any, any, infer R>
      ? R
      : never
    : never;

// One slot per metric tag, kept apart by the tag the phantom carries.
export type ProducersFor<Extkits extends ExtensionKits.Any> = {
  readonly [Tag in MetricExtensionKit.Tags<Extkits["metric"]>]: Types.Covariant<Tag>;
}[MetricExtensionKit.Tags<Extkits["metric"]>];

// A tag's slot: its producers, bound to the context their layer was given.
type Slot<Extkits extends ExtensionKits.Any> = {
  readonly producers: ReadonlyArray<MetricProducer.MetricProducer<Extkits>>;
  readonly sessionProducers: ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>>;
};

// A `Context` key is a string, so a tag names its own slot.
const slotName = (tag: string) => `trajs/produce/MetricProducerKit/${tag}`;

export class MetricProducerKit<Extkits extends ExtensionKits.Any> extends Effectable.Class<
  MetricProducer.MetricProducer<Extkits>,
  never,
  ProducersFor<Extkits>
> {
  readonly extkits: Extkits;

  constructor(extkits: Extkits) {
    super();
    this.extkits = extkits;
  }

  toLayer<P extends Producers<Extkits>, S extends SessionProducers<Extkits> = {}>(
    producers: P,
    sessionProducers?: S,
  ): Layer.Layer<ProducersFor<Extkits>, never, Requirements<P> | Requirements<S>> {
    type Needs = Requirements<P> | Requirements<S>;

    type Lists<Producer> = Record<string, ReadonlyArray<Producer> | undefined>;

    // SAFETY: `Requirements` unions what these producers need, and a producer that
    // needs less satisfies a slot that needs more.
    const byTag = producers as Lists<MetricProducer.MetricProducer<Extkits, Needs>>;

    // SAFETY: an absent record holds no producer.
    const sessions = (sessionProducers ?? {}) as Lists<
      MetricProducer.SessionMetricProducer<Extkits, Needs>
    >;

    const provided = Effect.context<Needs>().pipe(
      Effect.map((context) => {
        const slots = new Map<string, Slot<Extkits>>();

        for (const tag of new Set([...Object.keys(byTag), ...Object.keys(sessions)])) {
          slots.set(slotName(tag), {
            producers: (byTag[tag] ?? []).map(bind(context)),
            sessionProducers: (sessions[tag] ?? []).map(bindSession(context)),
          });
        }

        return Context.makeUnsafe<ProducersFor<Extkits>>(slots);
      }),
    );

    return Layer.effectContext(provided);
  }

  asEffect(): Effect.Effect<MetricProducer.MetricProducer<Extkits>, never, ProducersFor<Extkits>> {
    return Effect.map(Effect.context<ProducersFor<Extkits>>(), (context) => {
      const slots = Object.keys(this.extkits.metric.exts).map((tag) => readSlot(context, tag));
      const producers = slots.flatMap((slot) => slot.producers);
      const sessionProducers = slots.flatMap((slot) => slot.sessionProducers);

      return <ETrajectory>(
        trajectory: Trajectory.TrajectoryStream<Extkits, ETrajectory>,
      ): Stream.Stream<
        MetricProducer.MetricResult<Extkits>,
        ProduceError | TrajectoryError | ETrajectory
      > =>
        Effect.gen(function* () {
          // One copy for the session split and one per trajectory producer.
          const [forSessions, ...forProducers] = yield* trajectory.pipe(
            Stream.broadcastN({ n: producers.length + 1, capacity: 16 }),
          );

          return Stream.mergeAll(
            [
              ...producers.map((producer, index) => producer(forProducers[index])),
              // An unread split stalls once its buffer fills, so a kit without
              // session producers drains its copy instead.
              sessionProducers.length === 0
                ? forSessions.pipe(Stream.drain)
                : forSessions.pipe(
                    Trajectory.sessions(),
                    Stream.flatMap(([, session]) => sessionMetrics(session, sessionProducers), {
                      concurrency: "unbounded",
                    }),
                  ),
            ],
            { concurrency: "unbounded" },
          );
        }).pipe(Stream.unwrap);
    });
  }
}

export type Any = MetricProducerKit<ExtensionKits.Any>;

export const make = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): MetricProducerKit<Extkits> => new MetricProducerKit(extkits);

// Providing the context leaves what a slot holds needing nothing.
const bind =
  <R>(context: Context.Context<R>) =>
  <Extkits extends ExtensionKits.Any>(
    producer: MetricProducer.MetricProducer<Extkits, R>,
  ): MetricProducer.MetricProducer<Extkits> =>
  (source) =>
    Stream.provideContext(producer(source), context);

const bindSession =
  <R>(context: Context.Context<R>) =>
  <Extkits extends ExtensionKits.Any>(
    producer: MetricProducer.SessionMetricProducer<Extkits, R>,
  ): MetricProducer.SessionMetricProducer<Extkits> =>
  (source) =>
    Stream.provideContext(producer(source), context);

// A tag a kit carries may have no producer, so a missing slot reads as empty.
const readSlot = <Extkits extends ExtensionKits.Any>(
  context: Context.Context<ProducersFor<Extkits>>,
  tag: string,
): Slot<Extkits> => context.mapUnsafe.get(slotName(tag)) ?? { producers: [], sessionProducers: [] };

// `broadcastN` subscribes every copy before the source starts, so no session
// producer misses a part.
const sessionMetrics = <Extkits extends ExtensionKits.Any, ETrajectory>(
  session: Session.SessionStream<Extkits, ETrajectory>,
  producers: ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>>,
) =>
  Effect.gen(function* () {
    const copies = yield* session.pipe(Stream.broadcastN({ n: producers.length, capacity: 16 }));

    return Stream.mergeAll(
      producers.map((producer, index) => producer(copies[index])),
      { concurrency: "unbounded" },
    );
  }).pipe(Stream.unwrap);
