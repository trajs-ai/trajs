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
// The tags come from the produce kit, while each producer consumes the consume kit.
export type Producers<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any = Consume,
> = {
  readonly [Tag in MetricExtensionKit.Tags<Produce["metric"]>]?: ReadonlyArray<
    MetricProducer.MetricProducerOf<
      Consume,
      MetricExtensionKit.Extensions<Produce["metric"]>[Tag],
      any
    >
  >;
};

export type SessionProducers<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any = Consume,
> = {
  readonly [Tag in MetricExtensionKit.Tags<Produce["metric"]>]?: ReadonlyArray<
    MetricProducer.SessionMetricProducerOf<
      Consume,
      MetricExtensionKit.Extensions<Produce["metric"]>[Tag],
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
export type ProducersFor<Produce extends ExtensionKits.Any> = {
  readonly [Tag in MetricExtensionKit.Tags<Produce["metric"]>]: Types.Covariant<Tag>;
}[MetricExtensionKit.Tags<Produce["metric"]>];

// A tag's slot: its producers, bound to the context their layer was given.
type Slot<Consume extends ExtensionKits.Any, Produce extends ExtensionKits.Any = Consume> = {
  readonly producers: ReadonlyArray<MetricProducer.MetricProducer<Consume, Produce>>;
  readonly sessionProducers: ReadonlyArray<MetricProducer.SessionMetricProducer<Consume, Produce>>;
};

// A `Context` key is a string, so a tag names its own slot.
const slotName = (tag: string) => `trajs/produce/MetricProducerKit/${tag}`;

// Yielding a kit answers with one producer per produced tag, gathered from the
// context its layer provided.
export class MetricProducerKit<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any = Consume,
> extends Effectable.Class<
  MetricProducer.MetricProducer<Consume, Produce>,
  never,
  ProducersFor<Produce>
> {
  readonly consume: Consume;
  readonly produce: Produce;

  constructor(consume: Consume, produce: Produce) {
    super();
    this.consume = consume;
    this.produce = produce;
  }

  toLayer<P extends Producers<Consume, Produce>, S extends SessionProducers<Consume, Produce> = {}>(
    producers: P,
    sessionProducers?: S,
  ): Layer.Layer<ProducersFor<Produce>, never, Requirements<P> | Requirements<S>> {
    type Needs = Requirements<P> | Requirements<S>;

    type Lists<Producer> = Record<string, ReadonlyArray<Producer> | undefined>;

    // SAFETY: `Requirements` unions what these producers need, and a producer that
    // needs less satisfies a slot that needs more.
    const byTag = producers as Lists<MetricProducer.MetricProducer<Consume, Produce, Needs>>;

    // SAFETY: an absent record holds no producer.
    const sessions = (sessionProducers ?? {}) as Lists<
      MetricProducer.SessionMetricProducer<Consume, Produce, Needs>
    >;

    const provided = Effect.context<Needs>().pipe(
      Effect.map((context) => {
        const slots = new Map<string, Slot<Consume, Produce>>();

        for (const tag of new Set([...Object.keys(byTag), ...Object.keys(sessions)])) {
          slots.set(slotName(tag), {
            producers: (byTag[tag] ?? []).map(bind(context)),
            sessionProducers: (sessions[tag] ?? []).map(bindSession(context)),
          });
        }

        return Context.makeUnsafe<ProducersFor<Produce>>(slots);
      }),
    );

    return Layer.effectContext(provided);
  }

  asEffect(): Effect.Effect<
    MetricProducer.MetricProducer<Consume, Produce>,
    never,
    ProducersFor<Produce>
  > {
    return Effect.map(Effect.context<ProducersFor<Produce>>(), (context) => {
      const slots = Object.keys(this.produce.metric.exts).map((tag) =>
        readSlot<Consume, Produce>(context, tag),
      );

      const producers = slots.flatMap((slot) => slot.producers);
      const sessionProducers = slots.flatMap((slot) => slot.sessionProducers);

      return <ETrajectory>(
        trajectory: Trajectory.TrajectoryStream<Consume, ETrajectory>,
      ): Stream.Stream<
        MetricProducer.MetricResult<Produce>,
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

export const make = <Consume extends ExtensionKits.Any, Produce extends ExtensionKits.Any>(
  consume: Consume,
  produce: Produce,
): MetricProducerKit<Consume, Produce> => new MetricProducerKit(consume, produce);

// Providing the context leaves what a slot holds needing nothing.
const bind =
  <R>(context: Context.Context<R>) =>
  <Consume extends ExtensionKits.Any, Produce extends ExtensionKits.Any>(
    producer: MetricProducer.MetricProducer<Consume, Produce, R>,
  ): MetricProducer.MetricProducer<Consume, Produce> =>
  (source) =>
    Stream.provideContext(producer(source), context);

const bindSession =
  <R>(context: Context.Context<R>) =>
  <Consume extends ExtensionKits.Any, Produce extends ExtensionKits.Any>(
    producer: MetricProducer.SessionMetricProducer<Consume, Produce, R>,
  ): MetricProducer.SessionMetricProducer<Consume, Produce> =>
  (source) =>
    Stream.provideContext(producer(source), context);

// A tag a kit produces may have no producer, so a missing slot reads as empty.
const readSlot = <Consume extends ExtensionKits.Any, Produce extends ExtensionKits.Any>(
  context: Context.Context<ProducersFor<Produce>>,
  tag: string,
): Slot<Consume, Produce> =>
  context.mapUnsafe.get(slotName(tag)) ?? { producers: [], sessionProducers: [] };

// `broadcastN` subscribes every copy before the source starts, so no session
// producer misses a part.
const sessionMetrics = <
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  ETrajectory,
>(
  session: Session.SessionStream<Consume, ETrajectory>,
  producers: ReadonlyArray<MetricProducer.SessionMetricProducer<Consume, Produce>>,
) =>
  Effect.gen(function* () {
    const copies = yield* session.pipe(Stream.broadcastN({ n: producers.length, capacity: 16 }));

    return Stream.mergeAll(
      producers.map((producer, index) => producer(copies[index])),
      { concurrency: "unbounded" },
    );
  }).pipe(Stream.unwrap);
