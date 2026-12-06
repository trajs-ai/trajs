/**
 * Produces metric parts from a live trajectory without adding handlers to metric declarations.
 *
 * @stability stable
 */
import { type Array as Arr, Channel, Effect, Pipeable, type Pull, Stream } from "effect";
import { dual } from "effect/Function";

import type * as Extkits from "#/Extkits.ts";
import type * as MetricExtkit from "#/MetricExtkit.ts";
import * as Session from "#/Session.ts";
import type * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

type Producer<A, E> = (
  trajectory: Trajectory.ConversationStream<Extkits.Any>,
) => Stream.Stream<A, E>;

type ForTag<K extends MetricExtkit.Any, Tag> = Extract<
  MetricExtkit.Metrics<K>,
  { readonly _tag: Tag }
>;

/**
 * Independent computations over the same trajectory, with no service requirements of their own.
 *
 * **Details**
 *
 * A producer reads a {@link Trajectory.ConversationStream}.
 * A metric it emits therefore cannot reach it again.
 *
 * @stability stable
 * @category models
 */
export interface MetricProduce<K extends MetricExtkit.Any, E = never> extends Pipeable.Pipeable {
  readonly metricExtkit: K;
  readonly producers: ReadonlyArray<Producer<MetricExtkit.Metrics<K>, E>>;
}

/**
 * Creates an empty collection for the metrics declared by the kit.
 *
 * @stability stable
 * @category constructors
 */
export const make = <K extends MetricExtkit.Any>(metricExtkit: K): MetricProduce<K> => ({
  ...Pipeable.Prototype,
  metricExtkit,
  producers: [],
});

type Producers<K extends MetricExtkit.Any> = {
  readonly [Tag in keyof K["exts"]]?: Producer<ForTag<K, Tag>, unknown>;
};

type Errors<P> = Stream.Error<ReturnType<Extract<P[keyof P], Producer<unknown, unknown>>>>;

/**
 * Appends producers by metric tag without replacing earlier registrations.
 *
 * @stability stable
 * @category combinators
 */
export const add: {
  <K extends MetricExtkit.Any, P extends Producers<K>>(
    producers: P & Record<Exclude<keyof P, keyof K["exts"]>, never>,
  ): <E>(self: MetricProduce<K, E>) => MetricProduce<K, E | Errors<P>>;
  <K extends MetricExtkit.Any, E, P extends Producers<NoInfer<K>>>(
    self: MetricProduce<K, E>,
    producers: P & Record<Exclude<keyof P, keyof K["exts"]>, never>,
  ): MetricProduce<K, E | Errors<P>>;
} = dual(2, <K extends MetricExtkit.Any, E>(self: MetricProduce<K, E>, producers: Producers<K>) => {
  const registered: Array<Producer<MetricExtkit.Metrics<K>, unknown>> = [...self.producers];

  for (const tag in producers) {
    const produce = producers[tag];

    if (Object.hasOwn(producers, tag) && produce !== undefined) registered.push(produce);
  }

  return { ...self, producers: registered };
});

// Open the branch in the producer's scope even if the transformation never pulls its input.
const producerChannel = <A, E>(produce: Producer<A, E>) =>
  Channel.fromTransform(
    (
      pull: Pull.Pull<Arr.NonEmptyReadonlyArray<Trajectory.ConversationPart<Extkits.Any>>>,
      scope,
    ) => {
      const output = Effect.succeed(pull).pipe(Stream.fromPull, produce);

      return Channel.toPullScoped(output.channel, scope);
    },
  );

/**
 * Broadcasts the trajectory once and emits metric parts as producers yield them.
 * An empty collection leaves the source untouched.
 *
 * @stability stable
 * @category running
 */
export const run: {
  <K extends MetricExtkit.Any, E>(
    self: MetricProduce<K, E>,
  ): <X, R>(
    trajectory: Trajectory.ConversationStream<Extkits.Any, X, R>,
  ) => Stream.Stream<Session.MetricPart<K>, TrajectoryError | X | E, R>;
  <K extends MetricExtkit.Any, E, X, R>(
    trajectory: Trajectory.ConversationStream<Extkits.Any, X, R>,
    self: MetricProduce<K, E>,
  ): Stream.Stream<Session.MetricPart<K>, TrajectoryError | X | E, R>;
} = dual(
  2,
  <K extends MetricExtkit.Any, E, X, R>(
    trajectory: Trajectory.ConversationStream<Extkits.Any, X, R>,
    self: MetricProduce<K, E>,
  ) => {
    if (self.producers.length === 0) return Stream.empty;

    const part = Session.MetricPart<K>(self);

    return trajectory.pipe(
      Stream.broadcastN({ n: self.producers.length, capacity: 16 }),
      Effect.map((branches) =>
        Stream.mergeAll(
          self.producers.map((produce, index) =>
            branches[index].channel.pipe(
              Channel.pipeToOrFail(producerChannel(produce)),
              Stream.fromChannel,
            ),
          ),
          { concurrency: "unbounded" },
        ),
      ),
      Stream.unwrap,
      Stream.map((metric) => part.make({ metric })),
    );
  },
);
