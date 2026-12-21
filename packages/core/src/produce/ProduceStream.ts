import { Cause, Effect, Queue, Ref, Semaphore, Stream } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Session from "#/Session.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";
import * as TrajectoryStream from "#/TrajectoryStream.ts";

import * as MetricProducerKit from "./MetricProducerKit.ts";
import { ProduceError } from "./ProduceError.ts";
import * as SessionQueue from "./SessionQueue.ts";

export interface TrajectoryProduceStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends TrajectoryStream.TrajectoryStream<Extkits, E | ProduceError, R> {
  forkSession: (
    sessionId?: number,
  ) => Effect.Effect<SessionQueue.SessionEnqueue<Extkits>, ProduceError>;
  forkFromPart: (uuid: string) => Effect.Effect<SessionQueue.SessionEnqueue<Extkits>, ProduceError>;
}

interface SessionRegistration<Extkits extends ExtensionKits.Any> {
  readonly meta: TrajectoryParts.TrajectoryParts<Extkits>;
  readonly queue: SessionQueue.SessionDequeue<Extkits>;
}

const sessionStream = <Extkits extends ExtensionKits.Any>(
  registration: SessionRegistration<Extkits>,
): TrajectoryStream.TrajectoryStream<Extkits, ProduceError> =>
  Stream.make(registration.meta).pipe(Stream.concat(Stream.fromQueue(registration.queue)));

export const make = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Effect.Effect<TrajectoryProduceStream<Extkits>> =>
  Effect.gen(function* () {
    const registry = yield* Queue.unbounded<SessionRegistration<Extkits>, Cause.Done>();

    const sessionPart = TrajectoryParts.SessionPart<Extkits["extra"]>(extkits.extra);

    const queues = new Set<SessionQueue.SessionQueue<Extkits>>();
    const declared = new Set<number>();
    const content = new Set<string>();
    const ended = yield* Ref.make(false);
    const lock = yield* Semaphore.make(1);
    let nextSessionId = Session.mainSessionId + 1;

    const close = Effect.gen(function* () {
      if (yield* ended.pipe(Ref.getAndSet(true))) return;

      yield* Queue.shutdown(registry);
      yield* Effect.forEach(queues, Queue.shutdown, { discard: true });
    }).pipe(Semaphore.withPermit(lock));

    const register = (
      sessionId: number,
      session: TrajectoryParts.SessionPart<Extkits["extra"]>["session"],
    ): Effect.Effect<SessionQueue.SessionEnqueue<Extkits>, ProduceError> =>
      Effect.gen(function* () {
        if (yield* ended.pipe(Ref.get)) return yield* ProduceError.ended();

        const queue = yield* SessionQueue.make(extkits)(sessionId);
        const meta = sessionPart.make({ session });

        queues.add(queue);

        if (!(yield* Queue.offer(registry, { meta, queue }))) {
          queues.delete(queue);
          yield* Queue.shutdown(queue);

          return yield* ProduceError.ended();
        }

        declared.add(sessionId);

        return queue;
      });

    const forkSession = ((sessionId = Session.mainSessionId) =>
      Effect.gen(function* () {
        const known = declared.has(sessionId);

        if (sessionId !== Session.mainSessionId && !known)
          return yield* ProduceError.notFound(`session:${sessionId}`);

        const session = known
          ? Session.ResumeSession.make({ id: sessionId })
          : Session.MainSession(SessionExtensionKit.empty).make({ id: Session.mainSessionId });

        return yield* register(sessionId, session);
      }).pipe(
        Semaphore.withPermit(lock),
      )) satisfies TrajectoryProduceStream<Extkits>["forkSession"];

    const forkFromPart = ((uuid: string) =>
      Effect.gen(function* () {
        if (!content.has(uuid)) return yield* ProduceError.notFound(uuid);

        while (declared.has(nextSessionId)) nextSessionId++;

        const sessionId = nextSessionId++;

        return yield* register(
          sessionId,
          Session.SubSession(SessionExtensionKit.empty).make({ id: sessionId, fork: uuid }),
        );
      }).pipe(
        Semaphore.withPermit(lock),
      )) satisfies TrajectoryProduceStream<Extkits>["forkFromPart"];

    const source = Stream.fromQueue(registry).pipe(
      Stream.flatMap(sessionStream, { concurrency: "unbounded" }),
      Stream.tap((part) =>
        Effect.sync(() => {
          if (Attach.isContent(part)) content.add(part.uuid);
        }),
      ),
    );

    const stream = source.pipe(Stream.ensuring(close));

    return Object.assign(stream, { forkSession, forkFromPart });
  });

export const produceMetrics =
  <MetricExtkit extends MetricExtensionKit.Any, R>(
    producerKit: MetricProducerKit.MetricProducerKit<MetricExtkit, R>,
  ) =>
  <Extkits extends ExtensionKits.Any>(
    stream: TrajectoryProduceStream<Extkits>,
  ): TrajectoryProduceStream<Extkits, never, R> => {
    const metricPart = SessionParts.MetricPart<MetricExtkit>({ metric: producerKit.produce });

    const output = Effect.gen(function* () {
      const producer = yield* producerKit.asEffect();
      const [trajectory, input] = yield* stream.pipe(Stream.broadcastN({ n: 2, capacity: 16 }));

      const metrics = producer(input).pipe(
        Stream.map((metric) =>
          metricPart.make({ extTag: metric._tag, metric, attach: metric.attach }),
        ),
      );

      return trajectory.pipe(Stream.merge(metrics));
    }).pipe(Stream.unwrap);

    return Object.assign(output, {
      forkSession: stream.forkSession,
      forkFromPart: stream.forkFromPart,
    });
  };
