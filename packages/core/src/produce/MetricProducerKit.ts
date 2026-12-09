import { Data, Effect, Stream } from "effect";

import * as Extkits from "#/Extkits.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import * as MetricProducer from "./MetricProducer.ts";
import type { ProduceError } from "./ProduceError.ts";

export interface Registration<Extkits extends Extkits.Any, R = never> {
  readonly tag: MetricExtkit.Tags<Extkits["metricExtkit"]>;
  readonly metadata?: MetricProducer.MetricProducerMetadata;
  readonly producer: MetricProducer.MetricProducer<Extkits, R>;
}

export interface SessionRegistration<Extkits extends Extkits.Any, R = never> {
  readonly tag: MetricExtkit.Tags<Extkits["metricExtkit"]>;
  readonly metadata?: MetricProducer.MetricProducerMetadata;
  readonly producer: MetricProducer.SessionMetricProducer<Extkits, R>;
}

export class MetricProducerKit<Extkits extends Extkits.Any, R = never> extends Data.Class<{
  readonly extkits: Extkits;
  readonly registrations: ReadonlyArray<Registration<Extkits, R>>;
  readonly sessionRegistrations: ReadonlyArray<SessionRegistration<Extkits, R>>;
}> {}

export type Any = MetricProducerKit<Extkits.Any, any>;

export const make = <Extkits extends Extkits.Any>(extkits: Extkits): MetricProducerKit<Extkits> =>
  new MetricProducerKit<Extkits, never>({ extkits, registrations: [], sessionRegistrations: [] });

export const register =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.MetricProducerOf<
      Extkits,
      MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag],
      RProducer
    >,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <RKit>(kit: MetricProducerKit<Extkits, RKit>): MetricProducerKit<Extkits, RKit | RProducer> =>
    new MetricProducerKit<Extkits, RKit | RProducer>({
      extkits: kit.extkits,
      registrations: [...kit.registrations, { tag, metadata, producer }],
      sessionRegistrations: kit.sessionRegistrations,
    });

export const registerSession =
  <Extkits extends Extkits.Any, Tag extends MetricExtkit.Tags<Extkits["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.SessionMetricProducerOf<
      Extkits,
      MetricExtkit.Exts<Extkits["metricExtkit"]>[Tag],
      RProducer
    >,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <RKit>(kit: MetricProducerKit<Extkits, RKit>): MetricProducerKit<Extkits, RKit | RProducer> =>
    new MetricProducerKit<Extkits, RKit | RProducer>({
      extkits: kit.extkits,
      registrations: kit.registrations,
      sessionRegistrations: [...kit.sessionRegistrations, { tag, metadata, producer }],
    });

// The producers a kit registered under one tag, in registration order.
export const producersFor = <Extkits extends Extkits.Any, R>(
  kit: MetricProducerKit<Extkits, R>,
  tag: MetricExtkit.Tags<Extkits["metricExtkit"]>,
): ReadonlyArray<Registration<Extkits, R>> =>
  kit.registrations.filter((registration) => registration.tag === tag);

export const sessionProducersFor = <Extkits extends Extkits.Any, R>(
  kit: MetricProducerKit<Extkits, R>,
  tag: MetricExtkit.Tags<Extkits["metricExtkit"]>,
): ReadonlyArray<SessionRegistration<Extkits, R>> =>
  kit.sessionRegistrations.filter((registration) => registration.tag === tag);

// Opening each subscription in its producer's scope releases it even if the producer ignores its input.
const runCopy = <A, B, E, E2, R>(
  source: Stream.Stream<A, E>,
  producer: (source: Stream.Stream<A, E>) => Stream.Stream<B, E2, R>,
): Stream.Stream<B, E2, R> =>
  source.pipe(
    Stream.toPull,
    Effect.map((pull) => Effect.succeed(pull).pipe(Stream.fromPull, producer)),
    Stream.unwrap,
  );

// Each session producer reads a whole session, so a session is split the same
// way the trajectory is. `broadcastN` subscribes every copy before the source
// starts, so none of them misses a part.
const sessionMetrics = <Extkits extends Extkits.Any, ETrajectory, R>(
  session: Session.SessionStream<Extkits, ETrajectory>,
  registrations: ReadonlyArray<SessionRegistration<Extkits, R>>,
): Stream.Stream<
  MetricProducer.MetricResult<Extkits>,
  ProduceError | TrajectoryError | ETrajectory,
  R
> =>
  Effect.gen(function* () {
    const copies = yield* session.pipe(
      Stream.broadcastN({ n: registrations.length, capacity: 16 }),
    );

    return Stream.mergeAll(
      registrations.map(({ producer }, index) => runCopy(copies[index], producer)),
      { concurrency: "unbounded" },
    );
  }).pipe(Stream.unwrap);

export const run =
  <Extkits extends Extkits.Any, R>({
    registrations,
    sessionRegistrations,
  }: MetricProducerKit<Extkits, R>) =>
  <ETrajectory, RTrajectory>(
    trajectory: Trajectory.TrajectoryStream<Extkits, ETrajectory, RTrajectory>,
  ): Stream.Stream<
    MetricProducer.MetricResult<Extkits>,
    ProduceError | TrajectoryError | ETrajectory,
    R | RTrajectory
  > =>
    Effect.gen(function* () {
      // One copy for the session split and one per trajectory producer.
      const [forSessions, ...forProducers] = yield* trajectory.pipe(
        Stream.broadcastN({ n: registrations.length + 1, capacity: 16 }),
      );

      return Stream.mergeAll(
        [
          ...registrations.map(({ producer }, index) => runCopy(forProducers[index], producer)),
          // A split nobody reads stalls once a session's buffer fills, so a kit
          // without session producers drains its copy instead.
          sessionRegistrations.length === 0
            ? forSessions.pipe(Stream.drain)
            : forSessions.pipe(
                Trajectory.sessions(),
                Stream.flatMap(([, session]) => sessionMetrics(session, sessionRegistrations), {
                  concurrency: "unbounded",
                }),
              ),
        ],
        { concurrency: "unbounded" },
      );
    }).pipe(Stream.unwrap);
