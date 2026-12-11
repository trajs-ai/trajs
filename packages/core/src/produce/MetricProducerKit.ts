import { Context, Effect, Effectable, Layer, Stream } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import * as MetricProducer from "./MetricProducer.ts";
import type { ProduceError } from "./ProduceError.ts";

// The producers a kit is given, keyed by the metric tag they derive.
export type Producers<Extkits extends ExtensionKits.Any, R = never> = {
  readonly [Tag in MetricExtensionKit.Tags<Extkits["metricExtensionKit"]>]?: ReadonlyArray<
    MetricProducer.MetricProducerOf<
      Extkits,
      MetricExtensionKit.Extensions<Extkits["metricExtensionKit"]>[Tag],
      R
    >
  >;
};

export type SessionProducers<Extkits extends ExtensionKits.Any, R = never> = {
  readonly [Tag in MetricExtensionKit.Tags<Extkits["metricExtensionKit"]>]?: ReadonlyArray<
    MetricProducer.SessionMetricProducerOf<
      Extkits,
      MetricExtensionKit.Extensions<Extkits["metricExtensionKit"]>[Tag],
      R
    >
  >;
};

// What a layer supplies, named the way `Tool.HandlersFor` names a toolkit's.
export type ProducersFor<Extkits extends ExtensionKits.Any> =
  | Producers<Extkits>
  | SessionProducers<Extkits>;

// The records name what a caller supplies; what a kit runs once its layer is
// provided is the same producers flattened, with their own requirements captured.
// One string key per record, so a context holds one kit's producers.
const producersKey = <Extkits extends ExtensionKits.Any>(): Context.Service<
  Producers<Extkits>,
  ReadonlyArray<MetricProducer.MetricProducer<Extkits>>
> =>
  Context.Service<Producers<Extkits>, ReadonlyArray<MetricProducer.MetricProducer<Extkits>>>(
    "trajs/produce/MetricProducerKit/producers",
  );

const sessionProducersKey = <Extkits extends ExtensionKits.Any>(): Context.Service<
  SessionProducers<Extkits>,
  ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>>
> =>
  Context.Service<
    SessionProducers<Extkits>,
    ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>>
  >("trajs/produce/MetricProducerKit/sessionProducers");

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

  toLayer<R>(
    producers: Producers<Extkits, R>,
    sessionProducers: SessionProducers<Extkits, R> = {},
  ): Layer.Layer<ProducersFor<Extkits>, never, R> {
    const provided = Effect.context<R>().pipe(
      Effect.map((context) =>
        Context.make(producersKey<Extkits>(), resolve(producers, context)).pipe(
          Context.add(sessionProducersKey<Extkits>(), resolveSession(sessionProducers, context)),
        ),
      ),
    );

    return Layer.effectContext(provided);
  }

  asEffect(): Effect.Effect<MetricProducer.MetricProducer<Extkits>, never, ProducersFor<Extkits>> {
    return Effect.map(
      Effect.all([producersKey<Extkits>(), sessionProducersKey<Extkits>()]),
      ([producers, sessionProducers]) =>
        <ETrajectory, RSource>(
          trajectory: Trajectory.TrajectoryStream<Extkits, ETrajectory, RSource>,
        ): Stream.Stream<
          MetricProducer.MetricResult<Extkits>,
          ProduceError | TrajectoryError | ETrajectory,
          RSource
        > =>
          Effect.gen(function* () {
            // One copy for the session split and one per trajectory producer.
            const [forSessions, ...forProducers] = yield* trajectory.pipe(
              Stream.broadcastN({ n: producers.length + 1, capacity: 16 }),
            );

            return Stream.mergeAll(
              [
                ...producers.map((producer, index) => runCopy(forProducers[index], producer)),
                // A split nobody reads stalls once a session's buffer fills, so a
                // kit without session producers drains its copy instead.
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
          }).pipe(Stream.unwrap),
    );
  }
}

export type Any = MetricProducerKit<ExtensionKits.Any>;

export const make = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): MetricProducerKit<Extkits> => new MetricProducerKit(extkits);

const resolve = <Extkits extends ExtensionKits.Any, R>(
  producers: Producers<Extkits, R>,
  context: Context.Context<R>,
): ReadonlyArray<MetricProducer.MetricProducer<Extkits>> =>
  flatten<MetricProducer.MetricProducer<Extkits, R>>(producers).map((producer) =>
    bind(producer, context),
  );

const resolveSession = <Extkits extends ExtensionKits.Any, R>(
  producers: SessionProducers<Extkits, R>,
  context: Context.Context<R>,
): ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>> =>
  flatten<MetricProducer.SessionMetricProducer<Extkits, R>>(producers).map((producer) =>
    bindSession(producer, context),
  );

// A producer keeps the requirements it had while the context is in hand, so what
// a resolved kit holds needs nothing.
const bind =
  <Extkits extends ExtensionKits.Any, R>(
    producer: MetricProducer.MetricProducer<Extkits, R>,
    context: Context.Context<R>,
  ): MetricProducer.MetricProducer<Extkits> =>
  (source) =>
    Stream.provideContext(producer(source), context);

const bindSession =
  <Extkits extends ExtensionKits.Any, R>(
    producer: MetricProducer.SessionMetricProducer<Extkits, R>,
    context: Context.Context<R>,
  ): MetricProducer.SessionMetricProducer<Extkits> =>
  (source) =>
    Stream.provideContext(producer(source), context);

const flatten = <Item>(record: {
  readonly [tag: string]: ReadonlyArray<Item> | undefined;
}): ReadonlyArray<Item> => {
  const output: Array<Item> = [];

  for (const list of Object.values(record)) {
    if (list !== undefined) output.push(...list);
  }

  return output;
};

// Opening each subscription in its producer's scope releases it even if the
// producer ignores its input.
const runCopy = <From, To, E, E2, R, RSource>(
  source: Stream.Stream<From, E, RSource>,
  producer: (source: Stream.Stream<From, E, RSource>) => Stream.Stream<To, E2, R>,
): Stream.Stream<To, E2, R | RSource> =>
  source.pipe(
    Stream.toPull,
    Effect.map((pull) => Effect.succeed(pull).pipe(Stream.fromPull, producer)),
    Stream.unwrap,
  );

// Each session producer reads a whole session, so a session is split the same
// way the trajectory is. `broadcastN` subscribes every copy before the source
// starts, so none of them misses a part.
const sessionMetrics = <Extkits extends ExtensionKits.Any, ETrajectory, RSource>(
  session: Session.SessionStream<Extkits, ETrajectory, RSource>,
  producers: ReadonlyArray<MetricProducer.SessionMetricProducer<Extkits>>,
): Stream.Stream<
  MetricProducer.MetricResult<Extkits>,
  ProduceError | TrajectoryError | ETrajectory,
  RSource
> =>
  Effect.gen(function* () {
    const copies = yield* session.pipe(Stream.broadcastN({ n: producers.length, capacity: 16 }));

    return Stream.mergeAll(
      producers.map((producer, index) => runCopy(copies[index], producer)),
      { concurrency: "unbounded" },
    );
  }).pipe(Stream.unwrap);
