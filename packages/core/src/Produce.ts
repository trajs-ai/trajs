import { Data, DateTime, Effect } from "effect";

import * as Event from "#/Event.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as Session from "#/Session.ts";

type Meta = Readonly<{
  timestamp?: DateTime.Utc;
  startTimestamp?: DateTime.Utc;
  uuid?: string;
}>;

export interface Produce<Extkits extends Extkits.Any> {
  readonly sessionId: string;

  readonly extkits: Extkits;

  produceEvent: <ExtName extends keyof Extkits.EventExtkitOf<Extkits>["exts"]>(
    extName: ExtName,
  ) => (
    event: Omit<Event.Event<Extkits.EventExtOf<Extkits, ExtName>>, "patch"> &
      Readonly<{
        history?: Event.EventPrompt;
      }>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>, ProduceError>;

  produceMetric: <ExtName extends keyof Extkits.MetricExtkitOf<Extkits>["exts"]>(
    extName: ExtName,
  ) => (
    metric: Metric.Metric<Extkits.MetricExtOf<Extkits, ExtName>>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>, ProduceError>;

  produceResponse: (
    response: Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>["response"],
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>, ProduceError>;

  readonly end: Effect.Effect<boolean>;

  readonly fork: Effect.Effect<Produce<Extkits>>;
}

export class ProduceEnded extends Data.TaggedError("ProduceEnded") {
  override get message(): string {
    return "The produce has ended";
  }
}

export type ProduceErrorReason = ProduceEnded;

export class ProduceError extends Data.TaggedError("ProduceError")<{
  readonly reason: ProduceErrorReason;
}> {
  static readonly ended = () => new ProduceError({ reason: new ProduceEnded() });

  override get message(): string {
    return this.reason.message;
  }
}

export const make = <E extends Extkits.Any>(_extkits: E): Effect.Effect<Produce<E>> => {
  throw new Error("Not implemented");
};

export const asStream = <Extkits extends Extkits.Any>(
  _produce: Produce<Extkits>,
): Session.SessionStream<Extkits> => {
  throw new Error("Not implemented");
};
