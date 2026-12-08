import { type Array as Arr, Channel, Effect, type Pull, Stream } from "effect";
import { dual } from "effect/Function";

import type * as Extkits from "#/Extkits.ts";
import type * as MetricExtkit from "#/MetricExtkit.ts";
import type * as MetricProducer from "#/MetricProducer.ts";
import * as Session from "#/Session.ts";
import type * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

export interface MetricProducerKit<MetricExtkit extends MetricExtkit.Any, E = never> {
  readonly metricExtkit: MetricExtkit;
  readonly producers: ReadonlyArray<MetricProducer.MetricProducer<MetricExtkit, E>>;
}

export const make = <MetricExtkit extends MetricExtkit.Any>(
  metricExtkit: MetricExtkit,
): MetricProducerKit<MetricExtkit> => ({ metricExtkit, producers: [] });

type Producers<MetricExtkit extends MetricExtkit.Any> = {
  readonly [Tag in keyof MetricExtkit["exts"]]?: MetricProducer.MetricProducer<
    MetricExtkit,
    unknown
  >;
};

type Errors<P> = Stream.Error<ReturnType<Extract<P[keyof P], (...args: never) => void>>>;

export const add: {
  <MetricExtkit extends MetricExtkit.Any, P extends Producers<MetricExtkit>>(
    producers: P & Record<Exclude<keyof P, keyof MetricExtkit["exts"]>, never>,
  ): <E>(
    self: MetricProducerKit<MetricExtkit, E>,
  ) => MetricProducerKit<MetricExtkit, E | Errors<P>>;
  <MetricExtkit extends MetricExtkit.Any, E, P extends Producers<NoInfer<MetricExtkit>>>(
    self: MetricProducerKit<MetricExtkit, E>,
    producers: P & Record<Exclude<keyof P, keyof MetricExtkit["exts"]>, never>,
  ): MetricProducerKit<MetricExtkit, E | Errors<P>>;
} = dual(
  2,
  <MetricExtkit extends MetricExtkit.Any, E>(
    self: MetricProducerKit<MetricExtkit, E>,
    producers: Producers<MetricExtkit>,
  ) => {
    const registered: Array<MetricProducer.MetricProducer<MetricExtkit, unknown>> = [
      ...self.producers,
    ];

    for (const tag in producers) {
      const producer = producers[tag];

      if (Object.hasOwn(producers, tag) && producer !== undefined) registered.push(producer);
    }

    return { ...self, producers: registered };
  },
);

// Open the branch in the producer's scope even if the transformation never pulls its input.
const producerChannel = <MetricExtkit extends MetricExtkit.Any, E>(
  producer: MetricProducer.MetricProducer<MetricExtkit, E>,
) =>
  Channel.fromTransform(
    (pull: Pull.Pull<Arr.NonEmptyReadonlyArray<Trajectory.SourcePart<Extkits.Any>>>, scope) => {
      const output = Effect.succeed(pull).pipe(Stream.fromPull, producer);

      return Channel.toPullScoped(output.channel, scope);
    },
  );

export const run: {
  <MetricExtkit extends MetricExtkit.Any, E>(
    self: MetricProducerKit<MetricExtkit, E>,
  ): <X, R>(
    trajectory: Trajectory.SourceStream<Extkits.Any, X, R>,
  ) => Stream.Stream<Session.MetricPart<MetricExtkit>, TrajectoryError | X | E, R>;
  <MetricExtkit extends MetricExtkit.Any, E, X, R>(
    trajectory: Trajectory.SourceStream<Extkits.Any, X, R>,
    self: MetricProducerKit<MetricExtkit, E>,
  ): Stream.Stream<Session.MetricPart<MetricExtkit>, TrajectoryError | X | E, R>;
} = dual(
  2,
  <MetricExtkit extends MetricExtkit.Any, E, X, R>(
    trajectory: Trajectory.SourceStream<Extkits.Any, X, R>,
    self: MetricProducerKit<MetricExtkit, E>,
  ) => {
    if (self.producers.length === 0) return Stream.empty;

    const part = Session.MetricPart<MetricExtkit>(self);

    return trajectory.pipe(
      Stream.broadcastN({ n: self.producers.length, capacity: 16 }),
      Effect.map((branches) =>
        Stream.mergeAll(
          self.producers.map((producer, index) =>
            branches[index].channel.pipe(
              Channel.pipeToOrFail(producerChannel(producer)),
              Stream.fromChannel,
            ),
          ),
          { concurrency: "unbounded" },
        ),
      ),
      Stream.unwrap,
      Stream.map((metric) => part.make({ startTimestamp: undefined, metric })),
    );
  },
);
