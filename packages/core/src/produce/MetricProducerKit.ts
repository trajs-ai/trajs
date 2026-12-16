import { Effect, Effectable, Stream } from "effect";
import { dual } from "effect/Function";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as Metric from "#/Metric.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as Trajectory from "#/Trajectory.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

import { ProduceError } from "./ProduceError.ts";

export type MetricResult<
  Produce extends MetricExtensionKit.Any,
  Tag extends MetricExtensionKit.Tags<Produce> = MetricExtensionKit.Tags<Produce>,
> = {
  [Key in Tag]: Metric.Metric<MetricExtensionKit.ExtensionOfTag<Produce, Key>> &
    Metric.MetricAttach;
}[Tag];

export type MetricProducer<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  Result = MetricResult<Produce>,
> = (
  stream: Stream.Stream<Trajectory.TrajectoryPart<Consume>, ProduceError | TrajectoryError>,
) => Stream.Stream<Result, ProduceError | TrajectoryError>;

export class MetricProducerKit<
  Consume extends ExtensionKits.Any,
  Produce extends MetricExtensionKit.Any,
  R = never,
> extends Effectable.Class<MetricProducer<Consume, Produce>, ProduceError, R> {
  readonly consume: Consume;
  readonly produce: Produce;

  readonly reads: ReadonlyArray<
    readonly [tag: string, read: Effect.Effect<MetricProducer<Consume, Produce>, never, R>]
  >;

  constructor(
    consume: Consume,
    produce: Produce,
    reads: ReadonlyArray<
      readonly [tag: string, read: Effect.Effect<MetricProducer<Consume, Produce>, never, R>]
    > = [],
  ) {
    super();

    this.consume = consume;
    this.produce = produce;
    this.reads = reads;
  }

  asEffect(): Effect.Effect<MetricProducer<Consume, Produce>, ProduceError, R> {
    const tags = new Set<string>(this.produce.exts.map((extension) => extension.tag));

    return Effect.forEach(this.reads, ([tag, read]) =>
      tags.has(tag) ? read : Effect.fail(ProduceError.invalidPart(`Unknown metric '${tag}'`)),
    ).pipe(Effect.map(producerOf));
  }
}

export const make = <Consume extends ExtensionKits.Any, Produce extends MetricExtensionKit.Any>(
  consume: Consume,
  produce: Produce,
): MetricProducerKit<Consume, Produce> => new MetricProducerKit(consume, produce);

export const register: {
  <
    Consume extends ExtensionKits.Any,
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    tag: Tag,
    read:
      | MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ): (
    self: MetricProducerKit<Consume, Produce, R>,
  ) => MetricProducerKit<Consume, Produce, R | RRead>;
  <
    Consume extends ExtensionKits.Any,
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    self: MetricProducerKit<Consume, Produce, R>,
    tag: Tag,
    read:
      | MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ): MetricProducerKit<Consume, Produce, R | RRead>;
} = dual(
  3,
  <
    Consume extends ExtensionKits.Any,
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    self: MetricProducerKit<Consume, Produce, R>,
    tag: Tag,
    read:
      | MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Consume, Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ) =>
    new MetricProducerKit<Consume, Produce, R | RRead>(self.consume, self.produce, [
      ...self.reads,
      // SAFETY: `Tag` is one of `Produce`'s tags, so its result is a member of the full union.
      [tag, Effect.isEffect(read) ? read : Effect.succeed(read)] as any,
    ]),
);

const producerOf =
  <Consume extends ExtensionKits.Any, Produce extends MetricExtensionKit.Any>(
    reads: ReadonlyArray<MetricProducer<Consume, Produce>>,
  ): MetricProducer<Consume, Produce> =>
  (stream) => {
    if (reads.length === 0) return Stream.empty;

    if (reads.length === 1) return reads[0](stream);

    return Effect.gen(function* () {
      const copies = yield* stream.pipe(Stream.broadcastN({ n: reads.length, capacity: 16 }));

      const metrics = copies.map((copy, index) =>
        copy.pipe(
          Stream.toPull,
          Effect.map((pull) => Stream.fromPull(Effect.succeed(pull))),
          Effect.map(reads[index]),
          Stream.unwrap,
        ),
      );

      return Stream.mergeAll(metrics, { concurrency: "unbounded" });
    }).pipe(Stream.unwrap);
  };
