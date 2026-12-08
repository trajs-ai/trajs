import { Effect, Match, Queue, Schema, type Cause } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
import { ProduceError } from "#/produce/ProduceError.ts";
import * as Prompt from "#/Prompt.ts";
import * as Session from "#/Session.ts";

// A part schema defaults each of these, so a caller may leave any out.
export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

// A part requires every key `Meta` names, and `undefined` still takes the
// constructor default.
const fromMeta = (meta?: Meta) => ({
  timestamp: meta?.timestamp,
  startTimestamp: meta?.startTimestamp,
  uuid: meta?.uuid,
});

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

// A metric reports exactly one variant, so the tag names which fields follow.
const metricData = <Tag extends "Success" | "Failure", Fields extends object>(
  tag: Tag,
  fields: Fields,
) => ({ _tag: tag, ...fields });

// A declaration with no required field leaves `data` out of the input, and the
// part requires the key, so an omitted payload writes the empty one.
const payloadOf = <Ext extends EventExt.Any>(data: EventInput<Ext>["data"]) =>
  // SAFETY: `data` is optional only where the declaration accepts the empty
  // payload, and this is that payload.
  data ?? ({} as Schema.Schema.Type<Ext["dataSchema"]>);

// A part advances the prompt a reader holds: a patch rewrites it, and a prompt
// appends after the rewrite, so both are replayed in that order.
const advance = <E extends Extkits.Any>(
  prompt: Prompt.Prompt,
  part: Session.SessionParts<E>,
): Prompt.Prompt =>
  Match.value(part).pipe(
    Match.tag("Metric", () => prompt),
    Match.tag("Response", (part) =>
      Prompt.fromMessages([
        ...prompt.content,
        ...Prompt.fromResponseParts([part.response]).content,
      ]),
    ),
    Match.tag("Event", (part) => {
      const rewritten =
        part.event.patch === undefined ? prompt : Prompt.applyPatch(prompt, part.event.patch);

      return part.event.prompt === undefined
        ? rewritten
        : Prompt.fromMessages([...rewritten.content, ...part.event.prompt.content]);
    }),
    Match.exhaustive,
  );

// The rewrite that turns the prompt a produce holds into the history the event
// leaves behind. An unchanged history needs none.
const rewrite = (prompt: Prompt.Prompt, history?: Event.EventPrompt): Prompt.Patch | undefined => {
  if (history === undefined) return undefined;

  const patch = Prompt.diff(prompt, Prompt.fromMessages(history.content));

  return patch.length === 0 ? undefined : patch;
};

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
