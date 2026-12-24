import { Effect, Effectable, Stream } from "effect";
import { dual } from "effect/Function";

import type * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as Trajectory from "#/Trajectory.ts";

import { ProduceError } from "./ProduceError.ts";

type MetricOf<Ext extends MetricExtension.Any> = Ext extends MetricExtension.Any
  ? MetricExtension.Metric<Ext>
  : never;

export type MetricResult<
  Produce extends MetricExtensionKit.Any,
  Tag extends MetricExtensionKit.Tags<Produce> = MetricExtensionKit.Tags<Produce>,
> = {
  [Key in Tag]: MetricOf<MetricExtensionKit.ExtensionOfTag<Produce, Key>> &
    MetricExtension.MetricAttach;
}[Tag];

export type MetricProducer<
  Produce extends MetricExtensionKit.Any,
  Result = MetricResult<Produce>,
> = (stream: Trajectory.UnknownTrajectory<ProduceError>) => Stream.Stream<Result, ProduceError>;

interface Reads<Produce extends MetricExtensionKit.Any, R> {
  readonly [tag: string]: Effect.Effect<MetricProducer<Produce>, never, R>;
}

export class MetricProducerKit<
  Produce extends MetricExtensionKit.Any,
  R = never,
> extends Effectable.Class<MetricProducer<Produce>, ProduceError, R> {
  readonly produce: Produce;

  readonly reads: Reads<Produce, R>;

  constructor(produce: Produce, reads: Reads<Produce, R> = {}) {
    super();

    this.produce = produce;
    this.reads = reads;
  }

  asEffect(): Effect.Effect<MetricProducer<Produce>, ProduceError, R> {
    const tags = new Set<string>(Object.keys(this.produce.exts));

    return Effect.forEach(Object.entries(this.reads), ([tag, read]) =>
      tags.has(tag) ? read : Effect.fail(ProduceError.invalidPart(`Unknown metric '${tag}'`)),
    ).pipe(Effect.map(producerOf));
  }
}

export const make = <Produce extends MetricExtensionKit.Any>(
  produce: Produce,
): MetricProducerKit<Produce> => new MetricProducerKit(produce);

export const merge: {
  <Produce2 extends MetricExtensionKit.Any, R2>(
    that: MetricProducerKit<Produce2, R2>,
  ): <Produce extends MetricExtensionKit.Any, R>(
    self: MetricProducerKit<Produce, R>,
  ) => MetricProducerKit<MetricExtensionKit.Merged<[Produce, Produce2]>, R | R2>;
  <Produce extends MetricExtensionKit.Any, R, Produce2 extends MetricExtensionKit.Any, R2>(
    self: MetricProducerKit<Produce, R>,
    that: MetricProducerKit<Produce2, R2>,
  ): MetricProducerKit<MetricExtensionKit.Merged<[Produce, Produce2]>, R | R2>;
} = dual(
  2,
  <Produce extends MetricExtensionKit.Any, R, Produce2 extends MetricExtensionKit.Any, R2>(
    self: MetricProducerKit<Produce, R>,
    that: MetricProducerKit<Produce2, R2>,
  ) =>
    new MetricProducerKit<MetricExtensionKit.Merged<[Produce, Produce2]>, R | R2>(
      MetricExtensionKit.merge(self.produce, that.produce),
      // SAFETY: reads registered against either produce kit return metrics in the merged kit.
      {
        ...self.reads,
        ...that.reads,
      } as Reads<MetricExtensionKit.Merged<[Produce, Produce2]>, R | R2>,
    ),
);

export const register: {
  <
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    tag: Tag,
    read:
      | MetricProducer<Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ): (self: MetricProducerKit<Produce, R>) => MetricProducerKit<Produce, R | RRead>;
  <
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    self: MetricProducerKit<Produce, R>,
    tag: Tag,
    read:
      | MetricProducer<Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ): MetricProducerKit<Produce, R | RRead>;
} = dual(
  3,
  <
    Produce extends MetricExtensionKit.Any,
    Tag extends MetricExtensionKit.Tags<Produce> & string,
    RRead = never,
    R = never,
  >(
    self: MetricProducerKit<Produce, R>,
    tag: Tag,
    read:
      | MetricProducer<Produce, MetricResult<Produce, Tag>>
      | Effect.Effect<MetricProducer<Produce, MetricResult<Produce, Tag>>, never, RRead>,
  ) =>
    new MetricProducerKit<Produce, R | RRead>(self.produce, {
      ...self.reads,
      [tag]: Effect.isEffect(read) ? read : Effect.succeed(read),
    }),
);

const producerOf = <Produce extends MetricExtensionKit.Any>(
  reads: ReadonlyArray<MetricProducer<Produce>>,
): MetricProducer<Produce> => {
  // A producer drains the stream it is given, even when it emits no metrics.
  if (reads.length === 0) return (stream) => stream.pipe(Stream.drain);

  if (reads.length === 1) return reads[0];

  return (stream) =>
    Effect.gen(function* () {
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
