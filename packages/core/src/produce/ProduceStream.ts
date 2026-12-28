import { type Cause, Effect, Predicate, Queue, Semaphore, Stream } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as StreamingTrajectory from "#/StreamingTrajectory.ts";
import * as Trajectory from "#/Trajectory.ts";

import type * as MetricProducerKit from "./MetricProducerKit.ts";
import { ProduceError } from "./ProduceError.ts";
import * as SessionQueue from "./SessionQueue.ts";

export interface TrajectoryProduceStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends StreamingTrajectory.StreamingTrajectory<Extkits, E | ProduceError, R> {
  forkSession: (
    sessionId?: number,
  ) => Effect.Effect<SessionQueue.SessionEnqueue<Extkits>, ProduceError>;
  forkFromPart: (uuid: string) => Effect.Effect<SessionQueue.SessionEnqueue<Extkits>, ProduceError>;
  readonly end: Effect.Effect<void>;
}

const trackContent = <Extkits extends ExtensionKits.Any>(content: Set<string>) => {
  const text = new Set<string>();
  const reasoning = new Set<string>();
  const tools = new Set<string>();

  const pending = {
    "text-start": text,
    "text-end": text,
    "reasoning-start": reasoning,
    "reasoning-end": reasoning,
    "tool-params-start": tools,
    "tool-params-end": tools,
  };

  return (part: StreamingTrajectory.StreamingTrajectoryParts<Extkits>) => {
    if (Attach.isContent(part)) {
      content.add(part.uuid);

      return;
    }

    if (!Predicate.isTagged(part, "StreamingResponse") || "delta" in part.response) return;

    const { type, id } = part.response;
    const key = `${part.sessionId}:${id}`;

    if (type === "text-start" || type === "reasoning-start" || type === "tool-params-start") {
      pending[type].add(key);
    } else if (pending[type].delete(key) && part.uuid !== undefined) {
      content.add(part.uuid);
    }
  };
};

export const make = <Extkits extends ExtensionKits.Any>(
  extkits: Extkits,
): Effect.Effect<TrajectoryProduceStream<Extkits>> =>
  Effect.gen(function* () {
    const registry = yield* Queue.unbounded<
      StreamingTrajectory.StreamingTrajectory<Extkits, ProduceError>,
      Cause.Done
    >();

    const lock = yield* Semaphore.make(1);
    const withPermit = Semaphore.withPermit(lock);
    const makeQueue = SessionQueue.make(extkits);
    const sessionPart = Trajectory.SessionPart<Extkits["session"]>(extkits);

    const [main, sub, resume] = SessionExtension.Session<Extkits["session"]>(
      extkits.session,
    ).members;

    const queues = new Set<SessionQueue.SessionQueue<Extkits>>();
    const declared = new Set<number>();
    const content = new Set<string>();
    const track = trackContent<Extkits>(content);
    let nextSessionId = SessionExtension.mainSessionId + 1;
    let ended = false;

    const end = Effect.gen(function* () {
      if (ended) return;

      ended = true;
      yield* Queue.end(registry);
      yield* Effect.forEach(queues, Queue.end, { discard: true });
    }).pipe(Effect.uninterruptible, withPermit);

    const close = Effect.gen(function* () {
      ended = true;
      yield* Queue.shutdown(registry);
      yield* Effect.forEach(queues, Queue.shutdown, { discard: true });
      queues.clear();
    }).pipe(withPermit);

    const register = (session: SessionExtension.Session<Extkits["session"]>) =>
      Effect.gen(function* () {
        const queue = yield* makeQueue(session.id);
        const meta = sessionPart.make({ session });

        const release = Effect.gen(function* () {
          queues.delete(queue);
          yield* Queue.shutdown(queue);
        });

        const stream = Stream.make(meta).pipe(
          Stream.concat(Stream.fromQueue(queue)),
          Stream.ensuring(release),
        );

        queues.add(queue);
        declared.add(session.id);
        yield* Queue.offer(registry, stream);

        return queue;
      }).pipe(Effect.uninterruptible);

    const forkSession: TrajectoryProduceStream<Extkits>["forkSession"] = (
      id = SessionExtension.mainSessionId,
    ) =>
      Effect.gen(function* () {
        if (ended) return yield* ProduceError.ended();

        if (declared.has(id)) return yield* register(resume.make({ id }));

        if (id !== SessionExtension.mainSessionId)
          return yield* ProduceError.notFound(`session:${id}`);

        return yield* register(main.make({ id, extensions: {} }));
      }).pipe(withPermit);

    const forkFromPart: TrajectoryProduceStream<Extkits>["forkFromPart"] = (fork) =>
      Effect.gen(function* () {
        if (ended) return yield* ProduceError.ended();

        if (!content.has(fork)) return yield* ProduceError.notFound(fork);

        return yield* register(sub.make({ id: nextSessionId++, fork, extensions: {} }));
      }).pipe(withPermit);

    const stream = Stream.fromQueue(registry).pipe(
      Stream.flatten({ concurrency: "unbounded" }),
      Stream.tap((part) => Effect.sync(() => track(part))),
      Stream.ensuring(close),
    );

    return Object.assign(stream, { forkSession, forkFromPart, end });
  });

export const produceMetrics =
  <MetricExtkit extends MetricExtensionKit.Any, R>(
    producerKit: MetricProducerKit.MetricProducerKit<MetricExtkit, R>,
  ) =>
  <Extkits extends ExtensionKits.Any>(
    stream: TrajectoryProduceStream<Extkits>,
  ): TrajectoryProduceStream<Extkits, never, R> => {
    const metricPart = Session.MetricPart<MetricExtkit>({ metric: producerKit.produce });

    const output = Effect.gen(function* () {
      const producer = yield* producerKit.asEffect();
      const [trajectory, input] = yield* stream.pipe(Stream.broadcastN({ n: 2, capacity: 16 }));

      const metrics = input.pipe(
        StreamingTrajectory.fold,
        Trajectory.castKits(ExtensionKits.empty),
        producer,
        Stream.map((metric) =>
          metricPart.make({ extTag: metric._tag, metric, attach: metric.attach }),
        ),
      );

      return trajectory.pipe(Stream.merge(metrics));
    }).pipe(Stream.unwrap);

    return Object.assign(output, {
      forkSession: stream.forkSession,
      forkFromPart: stream.forkFromPart,
      end: stream.end,
    });
  };
