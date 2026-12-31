import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Exit,
  Latch,
  Option,
  Queue,
  Scope,
  Stream,
} from "effect";
import { Socket } from "effect/socket";

import { decode, encode, Flag, Frame, GoAway, ProtocolError } from "#/internal/frame.ts";
import * as LogicalStream from "#/internal/stream.ts";
import type { Options, Session } from "#/Yamux.ts";

interface Write {
  readonly frame: Frame;
  readonly done?: Deferred.Deferred<void, Socket.SocketError>;
}

interface Ping {
  readonly id: number;
  readonly start: bigint;
  readonly result: Deferred.Deferred<Duration.Duration, Socket.SocketError>;
}

export const make = (role: "client" | "server") =>
  Effect.fn(`Yamux.${role}`)(function* (socket: Socket.Socket, options: Options = {}) {
    const {
      maxInboundStreams = 1000,
      maxOutboundStreams = 1000,
      keepAliveInterval = "30 seconds",
    } = options;

    if (![maxInboundStreams, maxOutboundStreams].every((n) => Number.isSafeInteger(n) && n >= 0)) {
      return yield* LogicalStream.openError("Invalid Yamux stream limit");
    }

    const interval =
      keepAliveInterval === false ? Option.none() : Duration.fromInput(keepAliveInterval);

    if (
      keepAliveInterval !== false &&
      (Option.isNone(interval) || !Duration.isPositive(interval.value))
    ) {
      return yield* LogicalStream.openError("Invalid Yamux keep-alive interval");
    }

    const transport = yield* Scope.fork(yield* Effect.scope);
    const pull = yield* Scope.provide(Socket.readerBytes(socket), transport);
    const writer = yield* Scope.provide(socket.writer, transport);
    const writes = yield* Queue.bounded<Write>(64);
    const waiting = new Set<Deferred.Deferred<void, Socket.SocketError>>();
    const clock = yield* Clock.Clock;
    const incoming = yield* Latch.make();
    const streams = new Map<number, LogicalStream.Stream>();
    const pending = new Map<number, LogicalStream.Stream>();
    let nextId = role === "client" ? 1 : 2;
    let lastRemoteId = 0;
    let inbound = 0;
    let nextPing = 0;
    let activePing: Ping | undefined;
    let failure: Socket.SocketError | undefined;

    const enqueue = (write: Write) =>
      Queue.offer(writes, write).pipe(
        Effect.flatMap((accepted) =>
          accepted
            ? Effect.void
            : Effect.fail(failure ?? LogicalStream.closed(1006, "Yamux writer stopped")),
        ),
      );

    const flush = (frame: Frame) =>
      Effect.uninterruptibleMask((restore) => {
        const done = Deferred.makeUnsafe<void, Socket.SocketError>();
        waiting.add(done);

        return enqueue({ frame, done }).pipe(
          Effect.andThen(Deferred.await(done).pipe(restore)),
          Effect.ensuring(Effect.sync(() => waiting.delete(done))),
        );
      });

    const stop = (error: Socket.SocketError) =>
      Effect.suspend(() => {
        Queue.shutdownUnsafe(writes);

        for (const done of waiting) Deferred.doneUnsafe(done, Exit.fail(error));

        return Scope.close(transport, Exit.void);
      });

    const shutdown = (error: Socket.SocketError, code?: number) =>
      Effect.suspend(() => {
        if (failure) return Effect.void;
        failure = error;
        incoming.openUnsafe();

        if (activePing) Deferred.doneUnsafe(activePing.result, Exit.fail(error));

        for (const stream of streams.values()) stream.abort(error);

        if (code === undefined) return stop(error);

        return flush(Frame.GoAway({ code })).pipe(Effect.ensuring(stop(error)));
      });

    const close = shutdown(LogicalStream.closed(1000, "Yamux session closed"), GoAway.Normal);
    yield* Effect.addFinalizer(() => Effect.ignore(close));

    // Interrupting a logical writer must never leave a partial frame on the transport.
    yield* Queue.take(writes).pipe(
      Effect.flatMap(({ frame, done }) => {
        const write = writer.writeAll(encode(frame));

        return done ? write.pipe(Effect.tap(() => Deferred.succeed(done, undefined))) : write;
      }),
      Effect.forever,
      Effect.catchDefect((cause) =>
        Effect.fail(new Socket.SocketError({ reason: new Socket.SocketWriteError({ cause }) })),
      ),
      Effect.catch((error) => (failure ? stop(error) : shutdown(error))),
      Effect.ignore,
      Effect.forkIn(transport),
    );

    const send = (frame: Frame) =>
      Effect.suspend(() => (failure ? Effect.fail(failure) : flush(frame)));

    const sendControl = (frame: Frame) =>
      Effect.suspend(() => (failure ? Effect.fail(failure) : enqueue({ frame })));

    const create = Effect.fnUntraced(function* (id: number, outbound: boolean) {
      const stream = yield* LogicalStream.make(id, outbound, send, () => {
        if (streams.delete(id) && !outbound) inbound--;
        pending.delete(id);
      });

      streams.set(id, stream);

      if (!outbound) inbound++;

      return stream;
    });

    const open = Effect.acquireRelease(
      Effect.gen(function* () {
        if (failure) return yield* failure;

        if (streams.size - inbound >= maxOutboundStreams || nextId > 0xffff_ffff) {
          return yield* LogicalStream.openError("Yamux outbound stream limit reached");
        }

        const streamId = nextId;
        nextId += 2;

        return yield* create(streamId, true);
      }),
      (stream) => stream.release,
    ).pipe(
      Effect.tap(({ streamId }) =>
        send(Frame.WindowUpdate({ streamId, flags: Flag.SYN, delta: 0 })),
      ),
      Effect.map((stream) => stream.socket),
    );

    const accept = Effect.acquireRelease(
      Effect.gen(function* () {
        while (true) {
          if (failure) return yield* failure;
          const next = pending.entries().next();

          if (!next.done) {
            pending.delete(next.value[0]);

            return next.value[1];
          }

          incoming.closeUnsafe();
          yield* incoming.await;
        }
      }),
      (stream) => stream.release,
      { interruptible: true },
    ).pipe(Effect.map((stream) => stream.socket));

    const ping = Effect.gen(function* () {
      if (failure) return yield* failure;

      if (activePing) return yield* Deferred.await(activePing.result);
      const id = nextPing;
      nextPing = (nextPing + 1) >>> 0;
      const start = clock.monotonicTimeNanosUnsafe();
      const result = Deferred.makeUnsafe<Duration.Duration, Socket.SocketError>();
      activePing = { id, start, result };
      yield* sendControl(Frame.Ping({ id, flags: Flag.SYN })).pipe(Effect.uninterruptible);

      return yield* Deferred.await(result);
    });

    const onPing = Effect.fnUntraced(function* ({ id, flags }: Extract<Frame, { _tag: "Ping" }>) {
      if (flags === Flag.SYN) return yield* sendControl(Frame.Ping({ id, flags: Flag.ACK }));

      if (activePing?.id !== id) {
        return yield* new ProtocolError({ message: "Unexpected Ping response" });
      }

      const { result, start } = activePing;
      activePing = undefined;
      yield* Deferred.succeed(result, Duration.nanos(clock.monotonicTimeNanosUnsafe() - start));
    });

    const onStream = Effect.fnUntraced(function* (
      frame: Extract<Frame, { readonly streamId: number }>,
    ) {
      const { streamId, flags } = frame;

      if (flags & Flag.SYN) {
        if (streamId % 2 === nextId % 2 || streamId <= lastRemoteId) {
          return yield* new ProtocolError({ message: "Invalid Yamux stream ID" });
        }

        lastRemoteId = streamId;

        if (inbound >= maxInboundStreams) {
          return yield* sendControl(Frame.WindowUpdate({ streamId, flags: Flag.RST, delta: 0 }));
        }

        const stream = yield* create(streamId, false);
        yield* stream.receive(frame);
        yield* sendControl(Frame.WindowUpdate({ streamId, flags: Flag.ACK, delta: 0 }));
        pending.set(streamId, stream);
        incoming.openUnsafe();

        return;
      }

      const stream = streams.get(streamId);

      if (stream) yield* stream.receive(frame);
    });

    yield* decode(pull).pipe(
      Stream.runForEach((frame) =>
        Frame.$match(frame, {
          Data: onStream,
          WindowUpdate: onStream,
          Ping: onPing,
          GoAway: ({ code }) =>
            Effect.fail(
              LogicalStream.closed(code === GoAway.Normal ? 1000 : 1002, `Yamux GoAway (${code})`),
            ),
        }),
      ),
      Effect.catchDefect((cause) =>
        shutdown(
          new Socket.SocketError({ reason: new Socket.SocketReadError({ cause }) }),
          GoAway.InternalError,
        ),
      ),
      Effect.catchTags({
        ProtocolError: (cause) =>
          shutdown(
            new Socket.SocketError({ reason: new Socket.SocketReadError({ cause }) }),
            GoAway.ProtocolError,
          ),
        SocketError: (error) => shutdown(error),
      }),
      Effect.ignore,
      Effect.forkIn(transport),
    );

    if (Option.isSome(interval)) {
      yield* Effect.sleep(interval.value).pipe(
        Effect.andThen(ping),
        Effect.forever,
        Effect.ignore,
        Effect.forkIn(transport),
      );
    }

    return { open, accept, ping, close } satisfies Session;
  });
