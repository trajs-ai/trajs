import { Data, Effect, Queue, Schema, type Cause } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
import * as MetricExtkit from "#/MetricExtkit.ts";
import * as MetricProducer from "#/produce/MetricProducer.ts";
import * as MetricProducerKit from "#/produce/MetricProducerKit.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as Session from "#/Session.ts";

// A part schema defaults each of these, so a caller may leave any out.
export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

type ResponsePartOf<E extends Extkits.Any> = Session.ResponsePart<E["toolkit"], E["extraExtkit"]>;

// A declaration with no required field leaves `data` out of the input.
type Payload<S extends Schema.Constraint> =
  {} extends Schema.Schema.Type<S>
    ? { readonly data?: Schema.Schema.Type<S> }
    : { readonly data: Schema.Schema.Type<S> };

// An event the produce writes. `prompt` is the input the event adds to the next
// turn, and `history` is the whole history the event leaves behind.
export type EventInput<Ext extends EventExt.Any> = Payload<Ext["dataSchema"]> &
  Readonly<{
    prompt?: Event.EventPrompt;
    history?: Event.EventPrompt;
  }>;

export interface ResponseInput<E extends Extkits.Any> {
  readonly response: ResponsePartOf<E>["response"];
  readonly extra?: ResponsePartOf<E>["extra"];
}

// A metric names what it is attached to besides when it was taken.
export type MetricMeta = Readonly<Meta & { attach?: readonly [string, ...Array<string>] }>;

export interface MetricWriter<Ext extends MetricExt.Any, E extends Extkits.Any> {
  readonly success: (
    fields: Schema.Schema.Type<Metric.SuccessOf<Ext>>,
    meta?: MetricMeta,
  ) => Effect.Effect<Session.SessionParts<E>, ProduceError>;

  readonly failure: (
    fields: Schema.Schema.Type<Metric.FailureOf<Ext>>,
    meta?: MetricMeta,
  ) => Effect.Effect<Session.SessionParts<E>, ProduceError>;
}

export class Producer<E extends Extkits.Any, R = never> extends Data.Class<{
  readonly sessionId: number;

  readonly extkits: E;

  readonly queue: Queue.Queue<Session.SessionParts<E>, Cause.Done>;

  readonly metricProducerKit: MetricProducerKit.MetricProducerKit<E, R>;
}> {
  produceEvent<ExtName extends keyof Extkits.EventExtkitOf<E>["exts"]>(
    _extName: ExtName,
  ): (
    event: EventInput<Extkits.EventExtOf<E, ExtName>>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionParts<E>, ProduceError> {
    throw new Error("Not implemented");
  }

  produceMetric<ExtName extends keyof Extkits.MetricExtkitOf<E>["exts"]>(
    _extName: ExtName,
  ): MetricWriter<Extkits.MetricExtOf<E, ExtName>, E> {
    throw new Error("Not implemented");
  }

  produceResponse(
    _input: ResponseInput<E>,
    _meta?: Meta,
  ): Effect.Effect<Session.SessionParts<E>, ProduceError> {
    throw new Error("Not implemented");
  }

  get end(): Effect.Effect<boolean> {
    throw new Error("Not implemented");
  }

  get forkFromScratch(): Effect.Effect<Producer<E, R>> {
    throw new Error("Not implemented");
  }

  get forkFromLatest(): Effect.Effect<Producer<E, R>> {
    throw new Error("Not implemented");
  }

  forkFrom(_uuid: string): Effect.Effect<Producer<E, R>, ProduceError> {
    throw new Error("Not implemented");
  }
}

export const make = <E extends Extkits.Any>(_extkits: E): Effect.Effect<Producer<E>> => {
  throw new Error("Not implemented");
};

// The producer runs inside the produce over every part it wrote, forks included.
// The returned produce shares the queue and is the one that runs it.
export const registerMetricProducer =
  <E extends Extkits.Any, Tag extends MetricExtkit.Tags<E["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.MetricProducerOf<
      E,
      MetricExtkit.Exts<E["metricExtkit"]>[Tag],
      RProducer
    >,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <R>(self: Producer<E, R>): Producer<E, R | RProducer> =>
    new Producer({
      sessionId: self.sessionId,
      extkits: self.extkits,
      queue: self.queue,
      metricProducerKit: MetricProducerKit.register(
        tag,
        producer,
        metadata,
      )(self.metricProducerKit),
    });

export const registerSessionMetricProducer =
  <E extends Extkits.Any, Tag extends MetricExtkit.Tags<E["metricExtkit"]>, RProducer>(
    tag: Tag,
    producer: MetricProducer.SessionMetricProducerOf<
      E,
      MetricExtkit.Exts<E["metricExtkit"]>[Tag],
      RProducer
    >,
    metadata?: MetricProducer.MetricProducerMetadata,
  ) =>
  <R>(self: Producer<E, R>): Producer<E, R | RProducer> =>
    new Producer({
      sessionId: self.sessionId,
      extkits: self.extkits,
      queue: self.queue,
      metricProducerKit: MetricProducerKit.registerSession(
        tag,
        producer,
        metadata,
      )(self.metricProducerKit),
    });

// Reading a produce runs the producers registered on it, so the services they
// need are needed here.
export const asStream = <E extends Extkits.Any, R>(
  _producer: Producer<E, R>,
): Session.SessionStream<E, never, R> => {
  throw new Error("Not implemented");
};
