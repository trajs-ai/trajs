import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import {
  Array,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Redacted,
  Result,
  Schema,
  Sink,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { RpcMessage, RpcSerialization } from "effect/rpc";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";
import { Socket } from "effect/socket";
import { expect, test } from "vite-plus/test";

import {
  client,
  connect,
  control,
  host,
  input,
  local,
  native,
  run,
  sockets,
  text,
} from "./fixtures.ts";

const unavailable = new RpcClientError({
  reason: new Socket.SocketReadError({ cause: "response lost" }),
});

const unexpected = () => Effect.die("Unexpected control request");

const http: Remote.Client = {
  spawn: unexpected,
  close: unexpected,
  "process.exitStatus": unexpected,
  "process.isRunning": unexpected,
  "process.kill": unexpected,
  "process.unref": unexpected,
  "process.reref": unexpected,
};

const offline: RemoteSocket.Client = {
  stdio: Effect.fail(
    new Socket.SocketError({
      reason: new Socket.SocketOpenError({ kind: "Unknown", cause: "offline" }),
    }),
  ),
  pty: Effect.die("Unexpected PTY connection"),
};

const cat = ChildProcess.make("cat");
const sink = Sink.drain.pipe(Sink.as(Uint8Array.of(1)));

const invalid: ReadonlyArray<readonly [string, ChildProcess.Command]> = [
  ["numeric stdin", ChildProcess.make("cat", { stdin: 0 })],
  ["numeric stdout", ChildProcess.make("cat", { stdout: { stream: 1 } })],
  ["inherited stderr", ChildProcess.make("cat", { stderr: "inherit" })],
  ["inherited additional fd", ChildProcess.make("cat", { additionalFds: { fd3: 9 } })],
  [
    "non-final stdout sink",
    ChildProcess.make("cat", { stdout: sink }).pipe(ChildProcess.pipeTo(cat)),
  ],
  [
    "intermediate input",
    cat.pipe(
      ChildProcess.pipeTo(ChildProcess.make("cat", { stdin: input("ignored") })),
      ChildProcess.pipeTo(cat),
    ),
  ],
];

test.each(invalid)("rejects %s before sending a control request", (_, command) =>
  Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const error = yield* remote.spawn(command).pipe(Effect.flip);

    expect(error.reason._tag).toBe("RemoteChildProcessBadArgument");
  }).pipe(Effect.scoped, Effect.provide(client(http, offline)), Effect.runPromise),
);

test("a failed data connection is NotSent and never calls spawn", () =>
  Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const error = yield* remote.spawn(cat).pipe(Effect.flip);

    expect(error.reason).toMatchObject({
      _tag: "RemoteChildProcessUnavailable",
      outcome: "NotSent",
      method: "spawn",
    });
  }).pipe(Effect.scoped, Effect.provide(client(http, offline)), Effect.runPromise));

test.each([
  ["RemoteChildProcessUnavailable", unavailable],
  [
    "RemoteChildProcessProtocolError",
    new RpcClientError({
      reason: new RpcClientDefect({ message: "invalid response", cause: "decode" }),
    }),
  ],
] as const)(
  "a lost or invalid spawn response is %s with Unknown outcome and no replay",
  (tag, failure) => {
    const events: Array<string> = [];
    const ticket = Redacted.make(crypto.randomUUID());

    const socket = Effect.acquireRelease(
      Effect.sync(() => {
        events.push("connect");

        return {
          ticket,
          reader: { pull: Effect.never, upgrade: unexpected },
          writer: { write: unexpected, writeAll: unexpected },
        };
      }),
      () =>
        Effect.sync(() => {
          events.push("disconnect");
        }),
    );

    const layer = client(
      {
        ...http,
        spawn: (request) =>
          Effect.failSync(() => {
            expect(Redacted.value(request.ticket)).toBe(Redacted.value(ticket));
            events.push("spawn");

            return failure;
          }),
      },
      { ...offline, stdio: socket },
    );

    return Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;
      const error = yield* remote.spawn(cat).pipe(Effect.flip);

      expect(error.reason).toMatchObject({ _tag: tag, method: "spawn", outcome: "Unknown" });
      expect(events).toEqual(["connect", "spawn", "disconnect"]);
    }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
  },
);

test("only a successful exit observation is cached, including for exitCode", () => {
  let attempts = 0;
  const code = ChildProcessSpawner.ExitCode(41);

  const layer = Effect.gen(function* () {
    const server = yield* RemoteSocket.Stdio;
    const rpc = yield* control;

    return client(
      {
        ...rpc,
        "process.exitStatus": (id, options) =>
          Effect.gen(function* () {
            attempts++;

            if (attempts === 1) return yield* unavailable;

            return yield* rpc["process.exitStatus"](id, options);
          }),
      },
      sockets(server),
    );
  }).pipe(
    Layer.unwrap,
    Layer.provide(host(() => Effect.succeed(native({ stdout: input("ok") }, code)))),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);

    expect((yield* Effect.flip(child.exitStatus)).reason._tag).toBe(
      "RemoteChildProcessUnavailable",
    );
    expect(yield* text(child.stdout)).toBe("ok");
    expect(yield* child.exitStatus).toEqual({ _tag: "Exited", code });
    expect(yield* child.exitCode).toBe(41);
    expect(attempts).toBe(2);
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("interrupting an in-flight exit wait leaves the session usable", () => {
  const waiting = Deferred.makeUnsafe<void>();

  const handle = native({
    exitStatus: Deferred.succeed(waiting, undefined).pipe(Effect.andThen(Effect.never)),
  });

  const layer = local.pipe(Layer.provide(host(() => Effect.succeed(handle))));

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);
    const waiter = yield* child.exitStatus.pipe(Effect.forkScoped);

    yield* Deferred.await(waiting);
    yield* Fiber.interrupt(waiter);
    const result = yield* Fiber.await(waiter);

    expect(Exit.hasInterrupts(result)).toBe(true);
    expect(Exit.hasDies(result)).toBe(false);
    expect(yield* child.isRunning).toBe(true);
    yield* child.close;
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("kill preserves the signal for exitStatus and fails numeric exitCode", () =>
  Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);

    yield* child.kill({ killSignal: "SIGTERM" });
    expect(yield* child.exitStatus).toEqual({ _tag: "Signaled", signal: "SIGTERM" });
    expect((yield* Effect.flip(child.exitCode)).reason).toMatchObject({
      _tag: "RemoteChildProcessSignaled",
      signal: "SIGTERM",
    });
    yield* child.close;
  }).pipe(run));

test("unref and reref control the native reference without losing session ownership", () => {
  const events: Array<string> = [];

  const handle = native({
    unref: Effect.sync(() => {
      events.push("unref");

      return Effect.sync(() => {
        events.push("reref");
      });
    }),
  });

  const layer = local.pipe(
    Layer.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(handle), () =>
          Effect.sync(() => {
            events.push("released");
          }),
        ),
      ),
    ),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;

    yield* Effect.gen(function* () {
      const child = yield* remote.spawn(cat);
      const reref = yield* child.unref;

      expect(yield* child.isRunning).toBe(true);
      yield* reref;
      expect(events).toEqual(["unref", "reref"]);
    }).pipe(Effect.scoped);

    expect(events).toEqual(["unref", "reref", "released"]);
  }).pipe(Effect.provide(layer), Effect.runPromise);
});

test("close wakes pending readers and waits for native cleanup", () => {
  const reading = Deferred.makeUnsafe<void>();
  const released = Deferred.makeUnsafe<void>();

  const handle = native({
    stdout: Stream.fromEffect(
      Deferred.succeed(reading, undefined).pipe(Effect.andThen(Effect.never)),
    ),
  });

  const layer = local.pipe(
    Layer.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(handle), () => Deferred.succeed(released, undefined)),
      ),
    ),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);
    const reader = yield* child.stdout.pipe(Stream.runDrain, Effect.forkScoped);

    yield* Deferred.await(reading);
    yield* child.close;
    expect(yield* Deferred.isDone(released)).toBe(true);
    expect(Exit.hasDies(yield* Fiber.await(reader))).toBe(false);
    yield* child.close;
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("explicit close reports a lost acknowledgement through the typed error channel", () => {
  const layer = Effect.gen(function* () {
    const server = yield* RemoteSocket.Stdio;
    const rpc = yield* control;

    return client({ ...rpc, close: () => Effect.fail(unavailable) }, sockets(server));
  }).pipe(Layer.unwrap, Layer.provide(host(() => Effect.succeed(native()))));

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);
    const error = yield* Effect.flip(child.close);

    expect(error.reason).toMatchObject({
      _tag: "RemoteChildProcessUnavailable",
      method: "close",
      outcome: "Unknown",
    });
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("interrupting close releases the process even if the control request never reaches red", () => {
  const requested = Deferred.makeUnsafe<void>();
  const resume = Deferred.makeUnsafe<void>();
  const released = Deferred.makeUnsafe<void>();

  const layer = Effect.gen(function* () {
    const server = yield* RemoteSocket.Stdio;
    const rpc = yield* control;

    const close = Deferred.succeed(requested, undefined).pipe(
      Effect.andThen(Deferred.await(resume)),
    );

    return client({ ...rpc, close: () => close }, sockets(server));
  }).pipe(
    Layer.unwrap,
    Layer.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(native()), () =>
          Deferred.succeed(released, undefined),
        ),
      ),
    ),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);
    const closing = yield* child.close.pipe(Effect.forkScoped);

    yield* Deferred.await(requested);
    yield* Fiber.interrupt(closing).pipe(Effect.forkScoped);
    yield* Effect.promise(() => expect.poll(() => Deferred.isDoneUnsafe(released)).toBe(true));
  }).pipe(
    Effect.ensuring(Deferred.succeed(resume, undefined)),
    Effect.scoped,
    Effect.provide(layer),
    Effect.runPromise,
  );
});

test("a defect in the stdin source reaches the caller even when the child waits for EOF", () =>
  Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const defect = new Error("input producer crashed");
    const command = ChildProcess.make("cat", { stdin: Stream.die(defect) });
    const result = yield* remote.exitCode(command).pipe(Effect.forkScoped);

    yield* Effect.promise(() =>
      expect
        .poll(() => result.pollUnsafe(), { message: "still waiting for exit after stdin crashed" })
        .toBeDefined(),
    );
    const exit = yield* Fiber.await(result);

    expect(Exit.findDefect(exit).pipe(Result.getOrThrow)).toBe(defect);
  }).pipe(run));

test("a malformed output chunk fails the read with a protocol error", () => {
  const layer = Effect.gen(function* () {
    const server = yield* RemoteSocket.Stdio;
    const rpc = yield* control;
    const serialization = yield* RpcSerialization.RpcSerialization;
    const parser = serialization.makeUnsafe();
    const isMessage = Schema.is(RpcMessage.EncodedSchema);

    const corrupt = (frame: Uint8Array | string) => {
      const [message] = parser.decode(frame);

      if (!isMessage(message) || message._tag !== "Chunk") return frame;

      const encoded = parser.encode({ ...message, values: new Uint8Array() });

      if (!encoded) throw new Error("Expected a SchemaBinary envelope");

      return encoded;
    };

    return client(rpc, {
      ...offline,
      stdio: connect(server).pipe(
        Effect.orDie,
        Effect.map(({ ticket, reader, writer }) => {
          const pull = reader.pull.pipe(Effect.map(Array.map(corrupt)));

          return { ticket, reader: { ...reader, pull }, writer };
        }),
      ),
    });
  }).pipe(
    Layer.unwrap,
    Layer.provide([
      host(() => Effect.succeed(native({ stdout: input("hello") }))),
      RpcSerialization.layerSchemaBinary(),
    ]),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(cat);
    const error = yield* child.stdout.pipe(Stream.runDrain, Effect.flip);

    expect(error.reason).toMatchObject({
      _tag: "RemoteChildProcessProtocolError",
      method: "read",
      outcome: "Unknown",
    });
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("losing a write acknowledgement never replays input or opens a replacement connection", () => {
  const written = Deferred.makeUnsafe<void>();
  let connections = 0;
  let bytes = 0;

  const stdin = Sink.forEach((data: Uint8Array) =>
    Effect.gen(function* () {
      bytes += data.length;
      yield* Deferred.succeed(written, undefined);
    }),
  );

  const layer = Effect.gen(function* () {
    const rpc = yield* control;
    const server = yield* RemoteSocket.Stdio;

    return client(rpc, {
      ...offline,
      stdio: connect(server).pipe(
        Effect.orDie,
        Effect.map(({ ticket, reader, writer, disconnect }) => {
          connections++;

          const pull = Deferred.await(written).pipe(
            Effect.andThen(disconnect),
            Effect.andThen(
              Effect.fail(
                new Socket.SocketError({
                  reason: new Socket.SocketReadError({ cause: "lost ack" }),
                }),
              ),
            ),
          );

          return { ticket, reader: { ...reader, pull }, writer };
        }),
      ),
    });
  }).pipe(Layer.unwrap, Layer.provide(host(() => Effect.succeed(native({ stdin })))));

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;

    const child = yield* remote.spawn(
      ChildProcess.make("cat", { stdin: { stream: "pipe", endOnDone: false } }),
    );

    const error = yield* input("abc").pipe(Stream.run(child.stdin), Effect.flip);

    expect(error.reason).toMatchObject({
      _tag: "RemoteChildProcessUnavailable",
      outcome: "Unknown",
    });
    expect(bytes).toBe(3);
    expect(connections).toBe(1);
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});
