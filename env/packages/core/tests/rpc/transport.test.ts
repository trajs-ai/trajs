import { NodeSocketServer } from "@effect/platform-node";
import { ProcessError } from "@trajs/env/ProcessError";
import { RemoteSocket } from "@trajs/env/remote";
import { Context, Deferred, Effect, Fiber, Layer, Redacted, Result, Sink, Stream } from "effect";
import { NetAddress } from "effect/net";
import { Socket } from "effect/socket";
import { TestClock } from "effect/testing";
import { expect, test, vi } from "vite-plus/test";

const process: RemoteSocket.Process = {
  stdin: Sink.drain,
  stdout: Stream.empty,
  stderr: Stream.empty,
};

const sockets = Effect.gen(function* () {
  const server = yield* RemoteSocket.serverLayer.pipe(
    Layer.build,
    Effect.map(Context.get(RemoteSocket.Server)),
  );

  const listener = yield* NodeSocketServer.makeWebSocket({
    host: "127.0.0.1",
    port: 0,
    path: "/socket",
  });

  yield* listener
    .run((socket) => server.accept(socket).pipe(Effect.scoped))
    .pipe(Effect.forkScoped);
  const url = NetAddress.formatUrlUnsafe(listener.address, "ws");
  const closed = yield* Deferred.make<void>();

  const constructor = Layer.succeed(Socket.WebSocketConstructor, (url) => {
    const socket = new WebSocket(url);
    socket.addEventListener("close", () => Deferred.doneUnsafe(closed, Effect.void));

    return socket;
  });

  const client = yield* RemoteSocket.clientLayer(url + "/socket").pipe(
    Layer.provide(constructor),
    Layer.build,
    Effect.map(Context.get(RemoteSocket.Client)),
  );

  return { client, server, closed };
});

const openProcess = Effect.gen(function* () {
  const { client, server } = yield* sockets;
  const data = yield* client.process;
  const connection = yield* server.claim(data.ticket, Effect.void);

  return { data, connection };
});

test("two simultaneous claims for the same ticket have exactly one winner", () =>
  Effect.gen(function* () {
    const { client, server } = yield* sockets;
    const first = yield* client.process;
    const second = yield* client.pty;
    expect(Redacted.value(first.ticket)).not.toEqual(Redacted.value(second.ticket));

    const claim = () => server.claim(first.ticket, Effect.void).pipe(Effect.result);
    const results = yield* Effect.all([claim(), claim()], { concurrency: "unbounded" });
    expect(results.filter(Result.isSuccess)).toHaveLength(1);
    expect(yield* claim()).toSatisfy(Result.isFailure);
    yield* server.claim(second.ticket, Effect.void);
  }).pipe(Effect.scoped, Effect.runPromise));

test("an expired ticket closes its unclaimed socket and cannot be used later", () =>
  Effect.gen(function* () {
    const { client, server, closed } = yield* sockets;
    const { ticket } = yield* client.process;
    expect(yield* Deferred.isDone(closed)).toBe(false);
    yield* TestClock.adjust("1 day");
    yield* Deferred.await(closed);
    expect(yield* server.claim(ticket, Effect.void).pipe(Effect.flip)).toBeInstanceOf(
      Socket.SocketError,
    );
  }).pipe(Effect.provide(TestClock.layer()), Effect.scoped, Effect.runPromise));

test("a disconnected socket cannot be claimed even with a fresh ticket", () =>
  Effect.gen(function* () {
    const { client, server, closed } = yield* sockets;
    const { ticket } = yield* client.pty.pipe(Effect.scoped);
    yield* Deferred.await(closed);
    expect(yield* server.claim(ticket, Effect.void).pipe(Effect.flip)).toBeInstanceOf(
      Socket.SocketError,
    );
  }).pipe(Effect.scoped, Effect.runPromise));

test("stdin EOF follows every byte and completion waits for the single host sink", () =>
  Effect.gen(function* () {
    const { data, connection } = yield* openProcess;
    const eof = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    const received: Array<number> = [];

    const start = vi.fn(() =>
      Sink.forEach((bytes: Uint8Array) => Effect.sync(() => received.push(...bytes))).pipe(
        Sink.mapEffect(() =>
          Deferred.succeed(eof, undefined).pipe(Effect.andThen(Deferred.await(finish))),
        ),
      ),
    );

    yield* connection.process({ ...process, stdin: Sink.unwrap(Effect.sync(start)) });

    const writer = yield* Stream.make(Uint8Array.of(0, 255), Uint8Array.of(1, 2)).pipe(
      Stream.rechunk(1),
      Stream.run(data.stdin),
      Effect.forkScoped,
    );

    yield* Deferred.await(eof);
    expect(received).toEqual([0, 255, 1, 2]);
    expect(writer.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.join(writer);
    expect(start).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("host stdin failure at EOF reaches the writer even with empty input", () =>
  Effect.gen(function* () {
    const { data, connection } = yield* openProcess;

    const stdin = Sink.drain.pipe(
      Sink.mapEffect(() => Effect.fail(ProcessError.failed("cat", "broken pipe"))),
    );

    yield* connection.process({ ...process, stdin });
    const error = yield* Stream.empty.pipe(Stream.run(data.stdin), Effect.flip);
    expect(error.reason).toMatchObject({ _tag: "ProcessFailed", program: "cat" });
  }).pipe(Effect.scoped, Effect.runPromise));

test("ending PTY input keeps output live for subsequent terminal bytes", () =>
  Effect.gen(function* () {
    const { client, server } = yield* sockets;
    const data = yield* client.pty;
    const connection = yield* server.claim(data.ticket, Effect.void);
    const write = yield* Deferred.make<Uint8Array>();
    const outputEnded = vi.fn();
    const input = vi.fn();
    yield* connection.pty({
      input: Sink.forEach((bytes) => Effect.sync(() => input(...bytes))),
      output: Stream.fromEffect(Deferred.await(write)).pipe(
        Stream.ensuring(Effect.sync(() => outputEnded())),
      ),
    });

    yield* Stream.make(Uint8Array.of(13)).pipe(Stream.run(data.input));
    expect(input).toHaveBeenCalledExactlyOnceWith(13);
    expect(outputEnded).not.toHaveBeenCalled();
    yield* Deferred.succeed(write, Uint8Array.of(13, 10));
    expect(yield* data.output.pipe(Stream.mkUint8Array)).toEqual(Uint8Array.of(13, 10));
  }).pipe(Effect.scoped, Effect.runPromise));

test.for(["stdout", "stderr"] as const)(
  "a stalled %s reader leaves the other stream and stdin completion live",
  (stalled) =>
    Effect.gen(function* () {
      const { data, connection } = yield* openProcess;
      const other = stalled === "stdout" ? "stderr" : "stdout";
      const chunk = new Uint8Array(64 * 1024);
      const paused = yield* Deferred.make<void>();
      const resume = yield* Deferred.make<void>();

      let produced = 0;

      const large = Stream.range(1, 256, 1).pipe(
        Stream.map((index) => {
          produced = index;

          return chunk;
        }),
      );

      const marker = Uint8Array.of(255, 0);
      yield* connection.process({
        ...process,
        [stalled]: large,
        [other]: Stream.fromEffect(Deferred.await(paused).pipe(Effect.as(marker))),
      });

      const reader = yield* data[stalled].pipe(
        Stream.runFoldEffect(
          () => 0,
          (size, bytes) =>
            size === 0
              ? Deferred.succeed(paused, undefined).pipe(
                  Effect.andThen(Deferred.await(resume)),
                  Effect.as(bytes.length),
                )
              : Effect.succeed(size + bytes.length),
        ),
        Effect.forkScoped,
      );

      yield* Deferred.await(paused);
      expect(yield* data[other].pipe(Stream.mkUint8Array)).toEqual(marker);
      yield* Stream.empty.pipe(Stream.run(data.stdin));
      expect(produced).toBeLessThan(256);

      yield* Deferred.succeed(resume, undefined);
      expect(yield* Fiber.join(reader)).toBe(256 * chunk.length);
    }).pipe(Effect.scoped, Effect.runPromise),
);

test("an error on stdout is independent of stderr EOF", () =>
  Effect.gen(function* () {
    const { data, connection } = yield* openProcess;
    const bytes = Uint8Array.of(4, 0, 255);
    yield* connection.process({
      ...process,
      stdout: Stream.fail(ProcessError.failed("cat", "read failure")),
      stderr: Stream.make(bytes),
    });
    const error = yield* data.stdout.pipe(Stream.runDrain, Effect.flip);
    expect(error.reason).toMatchObject({ _tag: "ProcessFailed", program: "cat" });
    expect(yield* data.stderr.pipe(Stream.mkUint8Array)).toEqual(bytes);
  }).pipe(Effect.scoped, Effect.runPromise));
