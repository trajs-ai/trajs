import { Data, Effect, Fiber, Match, Queue, Ref, Schema, Stream, type Cause } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import * as Extkits from "#/Extkits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExt from "#/MetricExt.ts";
import * as MetricProducerKit from "#/MetricProducerKit.ts";
import * as Prompt from "#/Prompt.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

export class ProduceEnded extends Data.TaggedError("ProduceEnded") {
  override get message(): string {
    return "The produce has ended";
  }
}

export class ProduceNotFound extends Data.TaggedError("ProduceNotFound")<{
  readonly uuid: string;
}> {
  override get message(): string {
    return `No part with uuid '${this.uuid}' is in the produce`;
  }
}

export type ProduceErrorReason = ProduceEnded | ProduceNotFound;

export class ProduceError extends Data.TaggedError("ProduceError")<{
  readonly reason: ProduceErrorReason;
}> {
  static readonly ended = () => new ProduceError({ reason: new ProduceEnded() });

  static readonly notFound = (uuid: string) =>
    new ProduceError({ reason: new ProduceNotFound({ uuid }) });

  override get message(): string {
    return this.reason.message;
  }
}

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

export interface Produce<E extends Extkits.Any> {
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

  readonly forkFromScratch: Effect.Effect<Produce<E>>;

  readonly forkFromLatest: Effect.Effect<Produce<E>>;

  readonly forkFrom: (uuid: string) => Effect.Effect<Produce<E>, ProduceError>;
}

export const make = <E extends Extkits.Any>(
  extkits: E,
  metricProducerKit: MetricProducerKit.MetricProducerKit<E["metricExtkit"]>,
): Effect.Effect<Produce<E>> =>
  Ref.make(Trajectory.mainSessionId + 1).pipe(
    Effect.flatMap((nextSessionId) =>
      makeProduce(extkits, metricProducerKit, Trajectory.mainSessionId, nextSessionId, []),
    ),
  );

export const asStream = <Extkits extends Extkits.Any>(
  _produce: Produce<Extkits>,
): Session.SessionStream<Extkits> => {
  throw new Error("Not implemented");
};

// A fork names a new session, and a trajectory holds every fork of one session,
// so the family shares one counter.
const makeProduce = <E extends Extkits.Any>(
  extkits: E,
  metricProducerKit: MetricProducerKit.MetricProducerKit<E["metricExtkit"]>,
  sessionId: number,
  nextSessionId: Ref.Ref<number>,
  inherited: ReadonlyArray<Session.SessionParts<E>>,
): Effect.Effect<Produce<E>> =>
  Effect.gen(function* () {
    const parts = Session.parts(extkits);

    const queue = yield* Queue.unbounded<Session.SessionParts<E>, Cause.Done>();
    const sources = yield* Queue.unbounded<Trajectory.SourcePart<E>, Cause.Done>();

    // HACK: every part is kept so `forkFrom` can truncate at any uuid. Reading
    // the prefix back from a trajectory store would remove the need to keep it.
    const log = yield* Ref.make<Array<Session.SessionParts<E>>>([...inherited]);

    const history = yield* Ref.make(inherited.reduce(advance, Prompt.empty));

    // An empty registry reads nothing, so the feed is not offered parts that it
    // would hold forever.
    const feedsMetrics = metricProducerKit.producers.length > 0;

    if (feedsMetrics) {
      for (const part of inherited) {
        if (Trajectory.isSourcePart(part)) yield* Queue.offer(sources, part);
      }
    }

    const metrics = yield* Stream.fromQueue(sources).pipe(
      MetricProducerKit.run(metricProducerKit),
      Stream.runForEach((part) => Queue.offer(queue, part)),
      Effect.orDie,
      Effect.forkChild,
    );

    const publish = (part: Session.SessionParts<E>) =>
      Effect.gen(function* () {
        if (!(yield* Queue.offer(queue, part))) return yield* ProduceError.ended();

        yield* Ref.update(log, (entries) => {
          entries.push(part);

          return entries;
        });

        yield* Ref.update(history, (current) => advance(current, part));

        if (feedsMetrics && Trajectory.isSourcePart(part)) {
          yield* Queue.offer(sources, part);
        }

        return part;
      });

    // The metric face reads until the feed ends and so never finishes on its own,
    // which is why it is interrupted instead of awaited.
    const end = Effect.gen(function* () {
      yield* Queue.end(sources);
      yield* Fiber.interrupt(metrics);

      return yield* Queue.end(queue);
    });

    // A fork writes its parts into a new session of this trajectory's family.
    const fork = (entries: ReadonlyArray<Session.SessionParts<E>>) =>
      Effect.gen(function* () {
        const child = yield* Ref.getAndUpdate(nextSessionId, (id) => id + 1);

        return yield* makeProduce(extkits, metricProducerKit, child, nextSessionId, entries);
      });

    // A kit keys its extensions by tag, so the name a caller passes is the tag
    // the part carries.
    const produce: Produce<E> = {
      sessionId,
      extkits,
      queue,
      produceEvent: (extName) => (event, meta) =>
        Effect.gen(function* () {
          const current = yield* Ref.get(history);

          return yield* publish(
            parts.event({
              ...fromMeta(meta),
              sessionId,
              event: {
                _tag: extName,
                prompt: event.prompt,
                patch: rewrite(current, event.history),
                data: payloadOf(event.data),
              },
            }),
          );
        }),
      produceMetric: (extName) => {
        const write = <Data>(data: Data, meta?: MetricMeta) =>
          publish(
            parts.metric({
              ...fromMeta(meta),
              // SAFETY: the variant and its fields come from the declaration the
              // name selects, which a generic part input cannot spell out.
              metric: { _tag: extName, attach: meta?.attach, data } as Parameters<
                typeof parts.metric
              >[0]["metric"],
            }),
          );

        return {
          success: (fields, meta) => write(metricData("Success", fields), meta),
          failure: (fields, meta) => write(metricData("Failure", fields), meta),
        };
      },
      produceResponse: (input, meta) => {
        // SAFETY: a part written without extras carries none, so a declaration
        // the caller leaves out has to be optional on the part.
        const extra = (input.extra ?? {}) as Parameters<typeof parts.response>[0]["extra"];

        return publish(
          parts.response({ ...fromMeta(meta), sessionId, response: input.response, extra }),
        );
      },
      end,
      forkFromScratch: fork([]),
      forkFromLatest: Ref.get(log).pipe(Effect.flatMap(fork)),
      forkFrom: (forkUuid) =>
        Effect.gen(function* () {
          const entries = yield* Ref.get(log);
          const index = entries.findLastIndex((entry) => entry.uuid === forkUuid);

          if (index < 0) return yield* ProduceError.notFound(forkUuid);

          return yield* fork(entries.slice(0, index + 1));
        }),
    };

    return produce;
  });
