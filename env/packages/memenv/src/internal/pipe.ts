import { type Cause, Effect, Predicate, Queue, Sink, Stream } from "effect";

const encoder = new TextEncoder();

export const bytes = (value: string | Uint8Array) =>
  Predicate.isString(value) ? encoder.encode(value) : value;

export const make = Queue.bounded<Uint8Array, Cause.Done>(8);

export const output = Effect.gen(function* () {
  const queue = yield* make;

  const sink = Sink.forEach((chunk: string | Uint8Array) => Queue.offer(queue, bytes(chunk)));

  return { queue, stream: Stream.fromQueue(queue), sink: () => sink };
});
