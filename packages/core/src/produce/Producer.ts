import { Effect, Queue, Schema, type Cause } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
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

export interface Producer<E extends Extkits.Any> {
  readonly sessionId: number;

  readonly extkits: E;

  readonly queue: Queue.Queue<Session.SessionParts<E>, Cause.Done>;

  readonly produceEvent: <ExtName extends keyof Extkits.EventExtkitOf<E>["exts"]>(
    extName: ExtName,
  ) => (
    event: EventInput<Extkits.EventExtOf<E, ExtName>>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionParts<E>, ProduceError>;

  readonly produceMetric: <ExtName extends keyof Extkits.MetricExtkitOf<E>["exts"]>(
    extName: ExtName,
  ) => MetricWriter<Extkits.MetricExtOf<E, ExtName>, E>;

  readonly produceResponse: (
    input: ResponseInput<E>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionParts<E>, ProduceError>;

  readonly end: Effect.Effect<boolean>;

  readonly forkFromScratch: Effect.Effect<Producer<E>>;

  readonly forkFromLatest: Effect.Effect<Producer<E>>;

  readonly forkFrom: (uuid: string) => Effect.Effect<Producer<E>, ProduceError>;
}

export const asStream = <Extkits extends Extkits.Any>(
  _producer: Producer<Extkits>,
): Session.SessionStream<Extkits> => {
  throw new Error("Not implemented");
};
