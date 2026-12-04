import { DateTime, Effect } from "effect";

import * as Event from "#/Event.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as Prompt from "#/Prompt.ts";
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
        history?: Prompt.Prompt;
      }>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>>;

  produceMetric: <ExtName extends keyof Extkits.MetricExtkitOf<Extkits>["exts"]>(
    extName: ExtName,
  ) => (
    metric: Metric.Metric<Extkits.MetricExtOf<Extkits, ExtName>>,
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>>;

  produceResponse: (
    response: Session.ResponsePart<Extkits["toolkit"]>["response"],
    meta?: Meta,
  ) => Effect.Effect<Session.SessionPart<Extkits>>;

  readonly fork: Effect.Effect<Produce<Extkits>>;
}

export const make = <E extends Extkits.Any>(_extkits: E): Effect.Effect<Produce<E>> => {
  throw new Error("Not implemented");
};

export const asStream = <Extkits extends Extkits.Any>(
  _produce: Produce<Extkits>,
): Session.SessionStream<Extkits> => {
  throw new Error("Not implemented");
};
