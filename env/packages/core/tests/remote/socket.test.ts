import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Effect, Layer, Redacted } from "effect";
import { Socket } from "effect/socket";
import { expect, test } from "vite-plus/test";

const ticket = "e452c6fb-3a07-48bc-9754-d6c71aef8348";

const webSocket = (frames: Array<string>, events: Array<string>) =>
  Layer.succeed(Socket.WebSocketConstructor, (url) => {
    events.push(url);

    return {
      readyState: 1,
      addEventListener(type, listener) {
        if (type === "message")
          queueMicrotask(() => {
            for (const data of frames) listener({ data });
          });
      },
      removeEventListener() {},
      close() {
        events.push("close");
      },
      send() {
        throw new Error("Unexpected write during ticket exchange");
      },
    };
  });

test.each([
  ["http://example.test", "ws://example.test"],
  ["https://example.test/env/root", "wss://example.test/env/root"],
  ["wss://example.test/env/root/", "wss://example.test/env/root"],
])("preserves the full proxy prefix and opens independent connections for %s", (origin, base) => {
  const events: Array<string> = [];
  const layer = RemoteSocket.clientLayer(origin).pipe(Layer.provide(webSocket([ticket], events)));

  return Effect.gen(function* () {
    const socket = yield* RemoteSocket.Client;

    for (const open of [socket.stdio, socket.pty]) {
      const connection = yield* Effect.scoped(open);

      expect(Redacted.value(connection.ticket)).toBe(ticket);
    }

    expect(events).toEqual([base + "/stdio", "close", base + "/pty", "close"]);
  }).pipe(Effect.provide(layer), Effect.runPromise);
});

test("a malformed handshake fails and closes the socket without reconnecting", () => {
  const events: Array<string> = [];

  const layer = RemoteSocket.clientLayer("https://example.test").pipe(
    Layer.provide(webSocket(["invalid ticket"], events)),
  );

  return Effect.gen(function* () {
    const socket = yield* RemoteSocket.Client;
    const error = yield* socket.stdio.pipe(Effect.flip, Effect.scoped);

    expect(Socket.isSocketError(error)).toBe(true);
    expect(events).toEqual(["wss://example.test/stdio", "close"]);
  }).pipe(Effect.provide(layer), Effect.runPromise);
});
