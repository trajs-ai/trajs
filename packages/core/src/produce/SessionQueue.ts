import { Effect, Queue, type Cause } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtensionKit from "#/EventExtensionKit.ts";
import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Metric from "#/Metric.ts";
import * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import * as Response from "#/Response.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";

import { ProduceError } from "./ProduceError.ts";

type Parts<Extkits extends ExtensionKits.Any> = ReturnType<typeof Session.parts<Extkits>>;

export type Meta = Partial<Pick<Session.SessionPartMetas, "uuid" | "timestamp" | "startTimestamp">>;

export type ResponseInput<Extkits extends ExtensionKits.Any> = Response.Response<
  ExtensionKits.ToolkitOf<Extkits>
>;

export type ResponseExtra<Extkits extends ExtensionKits.Any> = ReturnType<
  typeof Session.ResponsePart<ExtensionKits.ToolkitOf<Extkits>, Extkits["extra"]>
>["~type.make.in"]["extra"];

export type MetricInput<Extkits extends ExtensionKits.Any> = MetricExtensionKit.Metrics<
  Extkits["metric"]
>;

export type EventInput<Extkits extends ExtensionKits.Any> = EventExtensionKit.Events<
  Extkits["event"]
>;

export interface SessionQueue<
  Extkits extends ExtensionKits.Any = ExtensionKits.Empty,
> extends Queue.Queue<Session.SessionParts<Extkits>, ProduceError | Cause.Done> {
  readonly sessionId: number;
  readonly parts: Parts<Extkits>;
}

export const make =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  (sessionId: number = Trajectory.mainSessionId): Effect.Effect<SessionQueue<Extkits>> =>
    Queue.unbounded<Session.SessionParts<Extkits>, ProduceError | Cause.Done>().pipe(
      Effect.map((queue) => Object.assign(queue, { sessionId, parts: Session.parts(extkits) })),
    );

export const enqueuePrompt =
  (input: Event.EventPrompt, meta?: Meta) =>
  <Extkits extends ExtensionKits.Any>(queue: SessionQueue<Extkits>) =>
    Queue.offer(queue, queue.parts.prompt({ ...meta, ...input, sessionId: queue.sessionId }));

export const enqueueResponse =
  <Extkits extends ExtensionKits.Any>(
    response: ResponseInput<Extkits>,
    options?: { readonly extra?: ResponseExtra<Extkits>; readonly meta?: Meta },
  ) =>
  (queue: SessionQueue<Extkits>) =>
    Queue.offer(
      queue,
      queue.parts.response({
        ...options?.meta,
        sessionId: queue.sessionId,
        response,
        extra: options?.extra,
      }),
    );

export const enqueueMetric =
  <Extkits extends ExtensionKits.Any>(
    metric: MetricInput<Extkits>,
    meta?: Meta & Metric.MetricAttach,
  ) =>
  (queue: SessionQueue<Extkits>) =>
    Queue.offer(queue, queue.parts.metric({ ...meta, extTag: metric._tag, metric }));

export const enqueueEvent =
  <Extkits extends ExtensionKits.Any>(event: EventInput<Extkits>, meta?: Meta) =>
  (queue: SessionQueue<Extkits>) =>
    Queue.offer(
      queue,
      queue.parts.event({
        ...meta,
        sessionId: queue.sessionId,
        extTag: event._tag,
        event,
      }),
    );

export const enqueueResponsePart = (part: Session.AnyResponsePart) => (queue: SessionQueue) =>
  Queue.offer(queue, part);

export const enqueueMetricPart = (part: Session.AnyMetricPart) => (queue: SessionQueue) =>
  Queue.offer(queue, part);

export const enqueueEventPart = (part: Session.AnyEventPart) => (queue: SessionQueue) =>
  Queue.offer(queue, part);
