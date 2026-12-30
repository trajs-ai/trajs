import { Cause, Effect, Latch, Predicate, Queue, Semaphore } from "effect";
import { Socket } from "effect/socket";

import { Flag, Frame, initialWindow, ProtocolError } from "#/internal/frame.ts";

const encoder = new TextEncoder();
const maxPayload = 64 * 1024;

export const closed = (code: number, closeReason: string) =>
  new Socket.SocketError({ reason: new Socket.SocketCloseError({ code, closeReason }) });

export const openError = (cause: string) =>
  new Socket.SocketError({ reason: new Socket.SocketOpenError({ kind: "Unknown", cause }) });

export type Stream = Effect.Success<ReturnType<typeof make>>;

export const make = Effect.fnUntraced(function* (
  streamId: number,
  outbound: boolean,
  send: (frame: Frame) => Effect.Effect<void, Socket.SocketError>,
  remove: () => void,
) {
  // The receive window bounds the queue because each entry consumes at least one byte.
  const incoming = yield* Queue.unbounded<Uint8Array, Socket.SocketError>();
  const writable = yield* Latch.make(true);
  const writes = yield* Semaphore.make(1);
  let awaitingAck = outbound;
  let reading = false;
  let readClosed = false;
  let writeClosed = false;
  let failure: Socket.SocketError | undefined;
  let sendWindow = initialWindow;
  let receiveWindow = initialWindow;
  let consumed = 0;

  const update = (flags: number, delta = 0) => send(Frame.WindowUpdate({ streamId, flags, delta }));

  const abort = (error: Socket.SocketError) => {
    if (failure) return;
    failure = error;
    remove();
    writable.openUnsafe();
    Queue.failCauseUnsafe(incoming, Cause.fail(error));

    if (!Predicate.isTagged(error.reason, "SocketCloseError") || error.reason.code !== 1000) {
      Queue.shutdownUnsafe(incoming);
    }
  };

  const reset = Effect.suspend(() => {
    if (failure || (readClosed && writeClosed)) return Effect.void;
    abort(closed(1006, "Yamux stream reset locally"));

    return update(Flag.RST);
  });

  const finish = Effect.suspend(() => {
    if (failure || writeClosed) return Effect.void;
    writeClosed = true;
    writable.openUnsafe();

    if (readClosed) remove();

    return update(Flag.FIN);
  });

  const release = Effect.suspend(() => (readClosed ? finish : reset)).pipe(Effect.ignore);

  const pull = Queue.takeAll(incoming).pipe(
    Effect.tap((chunks) => {
      if (readClosed || failure) return Effect.void;

      for (const chunk of chunks) consumed += chunk.length;

      if (consumed < initialWindow / 2) return Effect.void;
      const delta = consumed;
      consumed = 0;
      receiveWindow += delta;

      return update(0, delta);
    }),
  );

  const reader = Effect.acquireRelease(
    Effect.suspend(() => {
      if (failure) return Effect.fail(failure);

      if (reading) return Effect.fail(openError("Yamux stream already has a reader"));
      reading = true;

      return Effect.succeed({ pull, upgrade: Socket.SocketUpgradeError.unsupported });
    }),
    () => release,
  );

  const writeData = Effect.fnUntraced(function* (chunk: Uint8Array | string) {
    const bytes = Predicate.isString(chunk) ? encoder.encode(chunk) : chunk;
    let offset = 0;

    do {
      if (failure) return yield* failure;

      if (writeClosed) return yield* closed(1000, "Yamux writer closed");

      if (bytes.length === 0) return;

      if (sendWindow === 0) {
        yield* writable.await;
        continue;
      }

      const size = Math.min(bytes.length - offset, sendWindow, maxPayload);
      const data = bytes.subarray(offset, offset + size);
      offset += size;
      sendWindow -= size;

      if (sendWindow === 0) writable.closeUnsafe();
      yield* send(Frame.Data({ streamId, flags: 0, data }));
    } while (offset < bytes.length);
  });

  const writer: Socket.Writer = {
    write: (chunk) =>
      Socket.isCloseEvent(chunk)
        ? chunk.code === 1000
          ? finish
          : reset
        : writes.withPermit(writeData(chunk)),
    writeAll: (chunks) => writes.withPermit(Effect.forEach(chunks, writeData, { discard: true })),
  };

  const receive = Effect.fnUntraced(function* (
    frame: Extract<Frame, { readonly streamId: number }>,
  ) {
    if (frame.flags & Flag.RST) {
      abort(closed(1006, "Yamux stream reset by peer"));

      return;
    }

    if (frame.flags & Flag.ACK) {
      if (!awaitingAck) return yield* new ProtocolError({ message: "Unexpected ACK" });
      awaitingAck = false;
    }

    if (Frame.$is("WindowUpdate")(frame)) {
      if (sendWindow + frame.delta > 0xffff_ffff) {
        return yield* new ProtocolError({ message: "Send window overflow" });
      }

      sendWindow += frame.delta;

      if (sendWindow > 0) writable.openUnsafe();
    } else {
      if (readClosed || frame.data.length > receiveWindow) {
        return yield* new ProtocolError({ message: "Data outside receive window" });
      }

      receiveWindow -= frame.data.length;

      if (frame.data.length > 0) Queue.offerUnsafe(incoming, frame.data);
    }

    if (frame.flags & Flag.FIN) {
      readClosed = true;
      Queue.failCauseUnsafe(incoming, Cause.fail(closed(1000, "Yamux peer finished writing")));

      if (writeClosed) remove();
    }
  });

  const socket = Socket.make({
    reader,
    writer: Effect.acquireRelease(Effect.succeed(writer), () => Effect.ignore(finish)),
  });

  return { streamId, socket, release, receive, abort };
});
