import { Effect, Queue, type Cause } from "effect";

import * as EventExtension from "#/EventExtension.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as MetricExtension from "#/MetricExtension.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";
import * as SessionParts from "#/SessionParts.ts";

import { ProduceError } from "./ProduceError.ts";

type Parts<Extkits extends ExtensionKits.Any> = ReturnType<typeof SessionParts.parts<Extkits>>;

export type Meta = Partial<
  Pick<SessionParts.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">
>;

export type ResponseInput<Extkits extends ExtensionKits.Any> = Response.Response<
  ExtensionKits.ToolkitOf<Extkits>
>;

export type ResponseExtra<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof SessionParts.ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>
>["~type.make.in"]["extra"];

export type MetricInput<Extkits extends ExtensionKits.Any> = MetricExtensionKit.Metrics<
  Extkits["metric"]
>;

export type EventInput<Extkits extends ExtensionKits.Any> = EventExtensionKit.Events<
  Extkits["event"]
>;

export interface SessionEnqueue<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
> extends Queue.Enqueue<SessionParts.SessionParts<Extkits>, ProduceError | Cause.Done> {
  readonly sessionId: number;
  readonly parts: Parts<Extkits>;
}

export interface SessionDequeue<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
> extends Queue.Dequeue<SessionParts.SessionParts<Extkits>, ProduceError | Cause.Done> {
  readonly sessionId: number;
}

export type SessionQueue<Extkits extends ExtensionKits.Any = ExtensionKits.Empty> = Queue.Queue<
  SessionParts.SessionParts<Extkits>,
  ProduceError | Cause.Done
> &
  SessionEnqueue<Extkits>;

export const make =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  (sessionId: number = Session.mainSessionId): Effect.Effect<SessionQueue<Extkits>> =>
    Queue.unbounded<SessionParts.SessionParts<Extkits>, ProduceError | Cause.Done>().pipe(
      Effect.map((queue) =>
        Object.assign(queue, { sessionId, parts: SessionParts.parts(extkits) }),
      ),
    );

export const enqueuePrompt =
  (input: EventExtension.EventPrompt, meta?: Meta) =>
  <Extkits extends ExtensionKits.Any>(queue: SessionEnqueue<Extkits>) =>
    Queue.offer(queue, queue.parts.prompt({ ...meta, ...input, sessionId: queue.sessionId }));

export const enqueueResponse =
  <Extkits extends ExtensionKits.Any>(
    response: ResponseInput<Extkits>,
    options?: { readonly extra?: ResponseExtra<Extkits>; readonly meta?: Meta },
  ) =>
  (queue: SessionEnqueue<Extkits>) => {
    const part = queue.parts.response({
      ...options?.meta,
      sessionId: queue.sessionId,
      response,
      extra: options?.extra,
    });

    return Queue.offer(queue, part);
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
  (part: SessionParts.AnyResponsePart) => (queue: SessionEnqueue) =>
    Queue.offer(queue, part);

export const enqueueMetricPart = (part: SessionParts.AnyMetricPart) => (queue: SessionEnqueue) =>
  Queue.offer(queue, part);

export const enqueueEventPart = (part: SessionParts.AnyEventPart) => (queue: SessionEnqueue) =>
  Queue.offer(queue, part);
