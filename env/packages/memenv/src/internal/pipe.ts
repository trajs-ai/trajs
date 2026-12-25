import {
  type Cause,
  Context,
  Deferred,
  Effect,
  PlatformError,
  Predicate,
  Queue,
  Sink,
  Stream,
} from "effect";

const encoder = new TextEncoder();

export const bytes = (value: string | Uint8Array) =>
  Predicate.isString(value) ? encoder.encode(value) : value;

export const make = Queue.bounded<Uint8Array, Cause.Done>(8);

export const ioError = (
  method: string,
  _tag: PlatformError.SystemErrorTag,
  description: string,
  cause?: unknown,
) => PlatformError.systemError({ _tag, module: "Stdio", method, description, cause });

const Writer = Context.Reference<Deferred.Deferred<never, PlatformError.PlatformError> | undefined>(
  "@trajs/env-memenv/Writer",
  { defaultValue: () => undefined },
);

// A registered command can stay alive after its last write.
export const withWriter = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const writer = yield* Deferred.make<never, PlatformError.PlatformError>();

    return yield* run.pipe(
      Effect.provideService(Writer, writer),
      Effect.raceFirst(Deferred.await(writer)),
    );
  });

export const output = Effect.gen(function* () {
  const queue = yield* make;
  const closed = ioError("write", "WriteZero", "Broken pipe");
  let writer: Deferred.Deferred<never, PlatformError.PlatformError> | undefined;

  const sink = Sink.forEach((chunk: string | Uint8Array) =>
    Effect.gen(function* () {
      writer = yield* Writer;

      if (!(yield* Queue.offer(queue, bytes(chunk)))) return yield* closed;
    }),
  );

  const close = Effect.gen(function* () {
    yield* Queue.shutdown(queue);

    if (writer) yield* Deferred.fail(writer, closed);
  });

  return { queue, stream: Stream.fromQueue(queue), sink: () => sink, closed, close };
});
