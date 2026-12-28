import { type Cause, Effect, Queue } from "effect";

import type * as EventExtension from "#/EventExtension.ts";
import type * as EventExtensionKit from "#/EventExtensionKit.ts";
import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as MetricExtension from "#/MetricExtension.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as StreamingSession from "#/StreamingSession.ts";

import type { ProduceError } from "./ProduceError.ts";

type SessionParts<Extkits extends ExtensionKits.Any> =
  StreamingSession.StreamingSessionParts<Extkits>;

export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

type ResponsePart<Extkits extends ExtensionKits.Any> =
  | Session.ResponsePart<Extkits["tool"], Extkits["response"]>
  | StreamingSession.StreamingResponsePart<Extkits["response"]>;

export type ResponseInput<Extkits extends ExtensionKits.Any> = ResponsePart<Extkits>["response"];

export type MetricInput<Extkits extends ExtensionKits.Any> = MetricExtensionKit.Metrics<
  Extkits["metric"]
>;

export type EventInput<Extkits extends ExtensionKits.Any> = EventExtensionKit.Events<
  Extkits["event"]
>;

export interface SessionEnqueue<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
> extends Queue.Enqueue<SessionParts<Extkits>, ProduceError | Cause.Done> {
  readonly sessionId: number;
  readonly parts: ReturnType<typeof StreamingSession.parts<Extkits>>;
}

export interface SessionDequeue<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
> extends Queue.Dequeue<SessionParts<Extkits>, ProduceError | Cause.Done> {
  readonly sessionId: number;
}

export type SessionQueue<Extkits extends ExtensionKits.Any = ExtensionKits.Empty> = Queue.Queue<
  SessionParts<Extkits>,
  ProduceError | Cause.Done
> &
  SessionEnqueue<Extkits>;

export const make = <Extkits extends ExtensionKits.Any>(extkits: Extkits) => {
  const parts = StreamingSession.parts(extkits);

  return (
    sessionId: number = SessionExtension.mainSessionId,
  ): Effect.Effect<SessionQueue<Extkits>> =>
    Queue.unbounded<SessionParts<Extkits>, ProduceError | Cause.Done>().pipe(
      Effect.map((queue) => Object.assign(queue, { sessionId, parts })),
    );
};

export const enqueuePrompt =
  (input: EventExtension.EventPrompt, meta?: Meta) =>
  <Extkits extends ExtensionKits.Any>(queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, queue.parts.prompt({ ...meta, ...input, sessionId: queue.sessionId }));

export const enqueueResponse =
  <Extkits extends ExtensionKits.Any = ExtensionKits.Empty>(
    response: ResponseInput<Extkits>,
    options?: { readonly meta?: Meta },
  ) =>
  (queue: SessionEnqueue<Extkits>) => {
    const input = { ...options?.meta, sessionId: queue.sessionId, response };

    switch (response.type) {
      case "text-start":
      case "text-delta":
      case "reasoning-start":
      case "reasoning-delta":
      case "tool-params-start":
      case "tool-params-delta":
        return Queue.offer(queue, queue.parts.streamingResponse(input));
      case "text-end":
      case "reasoning-end":
      case "tool-params-end":
        return Queue.offer(queue, queue.parts.streamingResponseEnd(input));
      default:
        return Queue.offer(queue, queue.parts.response(input));
    }
  };

export const enqueueMetric =
  <Extkits extends ExtensionKits.Any>(
    metric: MetricInput<Extkits>,
    meta?: Meta & MetricExtension.MetricAttach,
  ) =>
  (queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, queue.parts.metric({ ...meta, extTag: metric._tag, metric }));

export const enqueueEvent =
  <Extkits extends ExtensionKits.Any>(event: EventInput<Extkits>, meta?: Meta) =>
  (queue: SessionEnqueue<Extkits>) => {
    const part = queue.parts.event({
      ...meta,
      sessionId: queue.sessionId,
      extTag: event._tag,
      event,
    });

    return Queue.offer(queue, part);
  };

export const enqueueResponsePart =
  <Extkits extends ExtensionKits.Any = ExtensionKits.Empty>(part: ResponsePart<Extkits>) =>
  (queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, part);

export const enqueueMetricPart =
  (part: Session.AnyMetricPart) =>
  <Extkits extends ExtensionKits.Any>(queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, part);

export const enqueueEventPart =
  (part: Session.AnyEventPart) =>
  <Extkits extends ExtensionKits.Any>(queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, part);
