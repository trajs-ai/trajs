import { RemoteChildProcessSpawner } from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Deferred, Effect, Fiber, Layer, PlatformError, Schedule, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { expect, test } from "vite-plus/test";

import { stdio } from "#/internal/stdio.ts";

import { connect, control, host, input, local, native, run, text } from "./fixtures.ts";

const attach = Effect.fnUntraced(function* (onRequest?: Parameters<typeof connect>[1]) {
  const client = yield* control;
  const { ticket, reader, writer } = yield* connect(yield* RemoteSocket.Stdio, onRequest);
  const command = { command: "cat", args: [], options: {} };

  const handle = yield* client.spawn({ ticket, command, pipes: [] });
  const socket = Socket.make({ reader: Effect.succeed(reader), writer: Effect.succeed(writer) });

  const protocol = yield* RpcClient.makeProtocolSocket({ retryPolicy: Schedule.recurs(0) }).pipe(
    Effect.provideService(Socket.Socket, socket),
    Effect.provide(RpcSerialization.layerSchemaBinary()),
  );

  const rpc = yield* RpcClient.make(stdio).pipe(
    Effect.provideService(RpcClient.Protocol, protocol),
  );

  return { rpc, close: client.close(handle) };
});

test("writes share one sink and end acknowledges only after the sink completes", () => {
  const ending = Deferred.makeUnsafe<void>();
  const finish = Deferred.makeUnsafe<void>();
  const received: Array<number> = [];
  let runs = 0;

  const stdin = Sink.unwrap(
    Effect.sync(() => {
      runs++;

      return Sink.forEach((data: Uint8Array) =>
        Effect.sync(() => {
          received.push(...data);
        }),
      ).pipe(
        Sink.mapEffect(() =>
          Deferred.succeed(ending, undefined).pipe(Effect.andThen(Deferred.await(finish))),
        ),
      );
    }),
  );

  return Effect.gen(function* () {
    const { rpc, close } = yield* attach();

    yield* rpc.write({ fd: 0, data: Uint8Array.of(0, 1) });
    yield* rpc.write({ fd: 0, data: Uint8Array.of(2, 255) });
    const end = yield* rpc.end({ fd: 0 }).pipe(Effect.forkScoped);

    yield* Deferred.await(ending);
    expect(received).toEqual([0, 1, 2, 255]);
    expect(runs).toBe(1);
    expect(end.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.join(end);
    yield* Effect.flip(rpc.write({ fd: 0, data: Uint8Array.of(3) }));
    expect(received).toEqual([0, 1, 2, 255]);
    yield* close;
  }).pipe(
    Effect.ensuring(Deferred.succeed(finish, undefined)),
    Effect.scoped,
    Effect.provide(host(() => Effect.succeed(native({ stdin })))),
    Effect.runPromise,
  );
});

test("a failing descriptor leaves the other stream and the process usable", () => {
  const failure = PlatformError.systemError({
    _tag: "BadResource",
    module: "test",
    method: "read",
    pathOrDescriptor: 1,
  });

  const handle = native({ stdout: Stream.fail(failure), stderr: input("still open") });

  return Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("cat"));
    const error = yield* child.stdout.pipe(Stream.runDrain, Effect.flip);

    expect(error.reason).toMatchObject({ tag: "BadResource", pathOrDescriptor: 1 });
    expect(yield* text(child.stderr)).toBe("still open");
    expect(yield* child.isRunning).toBe(true);
  }).pipe(
    Effect.scoped,
    Effect.provide(local.pipe(Layer.provide(host(() => Effect.succeed(handle))))),
    Effect.runPromise,
  );
});

test("a suspended stdout consumer neither buffers the entire source nor blocks stderr or stdin", () => {
  const reading = Deferred.makeUnsafe<void>();
  const written = Deferred.makeUnsafe<void>();
  const resume = Deferred.makeUnsafe<void>();
  let produced = 0;
  const data = new Uint8Array(64 * 1024);

  const handle = native({
    stdout: Stream.range(1, 1024, 1).pipe(
      Stream.map(() => {
        produced++;

        return data;
      }),
    ),
    stdin: Sink.forEach(() => Deferred.succeed(written, undefined)),
    stderr: Stream.fromEffect(Deferred.await(written)).pipe(Stream.as("ack"), Stream.encodeText),
  });

  return Effect.gen(function* () {
    const { rpc, close } = yield* attach();

    const out = yield* rpc.read({ fd: 1 }, { streamBufferSize: 1 }).pipe(
      Stream.tap(() =>
        Deferred.succeed(reading, undefined).pipe(Effect.andThen(Deferred.await(resume))),
      ),
      Stream.map((chunk) => chunk.byteLength),
      Stream.runSum,
      Effect.forkScoped,
    );

    yield* Deferred.await(reading);
    yield* rpc.write({ fd: 0, data: Uint8Array.of(1) });
    expect(yield* text(rpc.read({ fd: 2 }))).toBe("ack");
    expect(produced).toBeLessThan(1024);
    yield* Deferred.succeed(resume, undefined);
    expect(yield* Fiber.join(out)).toBe(1024 * data.byteLength);
    yield* close;
  }).pipe(Effect.scoped, Effect.provide(host(() => Effect.succeed(handle))), Effect.runPromise);
});

test("an interactive write can be repeated before half-close and output survives EOF", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const child = yield* remote.spawn(
      ChildProcess.make("sh", ["-c", "cat; printf done"], {
        stdin: { stream: "pipe", endOnDone: false },
      }),
    );

    const echoed = yield* Deferred.make<string>();

    const output = yield* child.stdout.pipe(
      Stream.decodeText,
      Stream.splitLines,
      Stream.tap((line) => Deferred.succeed(echoed, line)),
      Stream.runCollect,
      Effect.forkScoped,
    );

    yield* input("first\n").pipe(Stream.run(child.stdin));
    expect(yield* Deferred.await(echoed)).toBe("first");
    expect(yield* child.isRunning).toBe(true);
    yield* input("second\n").pipe(Stream.run(child.stdin));
    yield* child.endStdin;

    expect(yield* Fiber.join(output)).toEqual(["first", "second", "done"]);
    expect(yield* child.exitCode).toBe(0);
  }).pipe(run));

test("large binary input is split at the RPC limit with no lost or duplicated bytes", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("cat"));
    const bytes = Uint8Array.from({ length: 2 * 1024 * 1024 + 17 }, (_, index) => index % 251);

    const [out, code] = yield* Effect.all(
      [
        child.stdout.pipe(Stream.mkUint8Array),
        child.exitCode,
        Stream.succeed(bytes).pipe(Stream.run(child.stdin)),
      ],
      { concurrency: "unbounded" },
    );

    expect(Buffer.compare(out, bytes)).toBe(0);
    expect(code).toBe(0);
  }).pipe(run));

test("input, output and duplex FDs transfer independently of the standard streams", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const child = yield* remote.spawn(
      ChildProcess.make("sh", ["-c", "cat <&3 >&4; cat <&5 >&5; printf ok"], {
        additionalFds: { fd3: { type: "input" }, fd4: { type: "output" }, fd5: { type: "duplex" } },
      }),
    );

    const [four, five, out] = yield* Effect.all(
      [
        text(child.getOutputFd(4)),
        text(child.getOutputFd(5)),
        text(child.stdout),
        input("from 3").pipe(Stream.run(child.getInputFd(3))),
        input("both").pipe(Stream.run(child.getInputFd(5))),
      ],
      { concurrency: "unbounded" },
    );

    expect([four, five, out]).toEqual(["from 3", "both", "ok"]);
    expect(yield* child.exitCode).toBe(0);
  }).pipe(run));

test("exit status can precede the last output bytes", () => {
  const exited = Deferred.makeUnsafe<void>();
  const code = ChildProcessSpawner.ExitCode(9);

  const handle = native(
    {
      stdout: Stream.fromEffect(Deferred.await(exited)).pipe(Stream.as("tail"), Stream.encodeText),
    },
    code,
  );

  return Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("test"));

    expect(yield* child.exitCode).toBe(9);
    yield* Deferred.succeed(exited, undefined);
    expect(yield* text(child.stdout)).toBe("tail");
  }).pipe(
    Effect.scoped,
    Effect.provide(local.pipe(Layer.provide(host(() => Effect.succeed(handle))))),
    Effect.runPromise,
  );
});

test("a blocked native sink receives all earlier writes in order before concurrent EOF", () => {
  const blocked = Deferred.makeUnsafe<void>();
  const resume = Deferred.makeUnsafe<void>();
  const received: Array<number> = [];

  const stdin = Sink.forEach((bytes: Uint8Array) =>
    Effect.gen(function* () {
      yield* Deferred.succeed(blocked, undefined);
      yield* Deferred.await(resume);

      for (const byte of bytes) received.push(byte);
    }),
  );

  return Effect.gen(function* () {
    const secondArrived = yield* Deferred.make<void>();
    const endArrived = yield* Deferred.make<void>();
    let writes = 0;

    const { rpc, close } = yield* attach((message) => {
      if (message._tag !== "Request") return;

      if (message.tag === "write" && ++writes === 2)
        Deferred.doneUnsafe(secondArrived, Effect.void);

      if (message.tag === "end") Deferred.doneUnsafe(endArrived, Effect.void);
    });

    yield* rpc.write({ fd: 0, data: Uint8Array.of(1) });
    yield* Deferred.await(blocked);

    const second = yield* rpc.write({ fd: 0, data: Uint8Array.of(2) }).pipe(Effect.forkScoped);

    yield* Deferred.await(secondArrived);
    const end = yield* rpc.end({ fd: 0 }).pipe(Effect.forkScoped);

    yield* Deferred.await(endArrived);
    expect(end.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(resume, undefined);
    yield* Fiber.joinAll([second, end]);
    expect(received).toEqual([1, 2]);
    yield* close;
  }).pipe(
    Effect.ensuring(Deferred.succeed(resume, undefined)),
    Effect.scoped,
    Effect.provide(host(() => Effect.succeed(native({ stdin })))),
    Effect.runPromise,
  );
});

test("a native stdin failure surfaces at write or end without aborting stdout", () => {
  const failure = PlatformError.systemError({
    _tag: "BadResource",
    module: "test",
    method: "write",
    pathOrDescriptor: 0,
  });

  const handle = native({
    stdin: Sink.forEach(() => Effect.fail(failure)),
    stdout: input("still readable"),
  });

  return Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("test"));
    const error = yield* input("data").pipe(Stream.run(child.stdin), Effect.flip);

    expect(error.reason).toMatchObject({ tag: "BadResource", pathOrDescriptor: 0 });
    expect(yield* text(child.stdout)).toBe("still readable");
    expect(yield* child.isRunning).toBe(true);
  }).pipe(
    Effect.scoped,
    Effect.provide(local.pipe(Layer.provide(host(() => Effect.succeed(handle))))),
    Effect.runPromise,
  );
});

test("decoding spans multibyte characters and CRLF split across output chunks", () => {
  const bytes = new TextEncoder().encode("世界\r\nlast");

  const stdout = Stream.fromIterable(bytes, { chunkSize: 1 }).pipe(
    Stream.map((byte) => Uint8Array.of(byte)),
  );

  return Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    expect(yield* remote.lines(ChildProcess.make("test"))).toEqual(["世界", "last"]);
  }).pipe(
    Effect.provide(local.pipe(Layer.provide(host(() => Effect.succeed(native({ stdout })))))),
    Effect.runPromise,
  );
});

test("an intervening stderr message cannot corrupt a partial UTF-8 character on stdout", () => {
  const prompt = Deferred.makeUnsafe<void>();
  const warning = Deferred.makeUnsafe<void>();
  const bytes = new TextEncoder().encode(">界");

  const stdout = Stream.succeed(bytes.subarray(0, 2)).pipe(
    Stream.concat(Stream.fromEffect(Deferred.await(warning).pipe(Effect.as(bytes.subarray(2))))),
  );

  const stderr = Stream.fromEffect(Deferred.await(prompt)).pipe(Stream.as("!"), Stream.encodeText);
  const layer = local.pipe(Layer.provide(host(() => Effect.succeed(native({ stdout, stderr })))));

  return Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const output = yield* remote
      .streamString(ChildProcess.make("test"), { includeStderr: true })
      .pipe(
        Stream.tap((text) => {
          if (text.includes(">")) return Deferred.succeed(prompt, undefined);

          if (text.includes("!")) return Deferred.succeed(warning, undefined);

          return Effect.void;
        }),
        Stream.mkString,
      );

    expect(output).toBe(">!界");
  }).pipe(Effect.provide(layer), Effect.runPromise);
});

test("unconfigured extra descriptors drain input and yield empty output", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("cat"));

    yield* input("ignored").pipe(Stream.run(child.getInputFd(3)));
    expect(yield* text(child.getOutputFd(4))).toBe("");
    yield* input("ok").pipe(Stream.run(child.stdin));
    expect(yield* text(child.stdout)).toBe("ok");
  }).pipe(run));
