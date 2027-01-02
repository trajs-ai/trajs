import { NodeServices } from "@effect/platform-node";
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Deferred, Effect, Fiber, Layer, PlatformError, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { expect, test } from "vite-plus/test";

import { client, connect, control, host, input, local, native } from "./fixtures.ts";

const node = Remote.handlerLayer.pipe(Layer.provide(NodeServices.layer));

const observe = (handlers: typeof node = node) => {
  const reads = new Set<string | number>();
  let acknowledgements = 0;
  let bytes = 0;
  let connections = 0;

  const layer = Effect.gen(function* () {
    const server = yield* RemoteSocket.Stdio;
    const rpc = yield* control;

    return client(rpc, {
      stdio: connect(server, (message) => {
        if (message._tag === "Request" && message.tag === "read") reads.add(message.id);

        if (message._tag === "Ack" && reads.has(message.requestId)) acknowledgements++;
      }).pipe(
        Effect.orDie,
        Effect.map(({ ticket, reader, writer }) => {
          connections++;

          const pull = reader.pull.pipe(
            Effect.tap((frames) =>
              Effect.sync(() => {
                for (const frame of frames) bytes += frame.length;
              }),
            ),
          );

          return { ticket, reader: { ...reader, pull }, writer };
        }),
      ),
      pty: Effect.die("Unexpected PTY connection"),
    });
  }).pipe(Layer.unwrap, Layer.provide(handlers));

  return {
    layer,
    acknowledgements: () => acknowledgements,
    bytes: () => bytes,
    connections: () => connections,
  };
};

test("exitCode drains large stdout and stderr remotely without sending the payload", () => {
  const wire = observe();

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;

    const command = ChildProcess.make("sh", [
      "-c",
      "head -c 4194304 /dev/zero; head -c 4194304 /dev/zero >&2; exit 13",
    ]);

    expect(yield* remote.exitCode(command)).toBe(13);
    expect(wire.bytes()).toBeLessThan(64 * 1024);
    expect(wire.connections()).toBe(1);
  }).pipe(Effect.provide(wire.layer), Effect.runPromise);
});

test("a pipeline uses one data connection and keeps intermediate bytes and unused stderr on the host", () => {
  const wire = observe();

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;

    const command = ChildProcess.make("head", ["-c", "4194304", "/dev/zero"]).pipe(
      ChildProcess.pipeTo(ChildProcess.make("sh", ["-c", "head -c 2097152 /dev/zero >&2; wc -c"])),
    );

    expect((yield* remote.string(command)).trim()).toBe("4194304");
    expect(wire.bytes()).toBeLessThan(64 * 1024);
    expect(wire.connections()).toBe(1);
  }).pipe(Effect.provide(wire.layer), Effect.runPromise);
});

test("an explicit stderr sink overrides remote draining for text helpers", () => {
  const consumed = Deferred.makeUnsafe<void>();
  let bytes = 0;

  const stderr = Sink.forEach((data: Uint8Array) =>
    Effect.sync(() => {
      bytes += data.length;

      if (bytes === 1024 * 1024) Deferred.doneUnsafe(consumed, Effect.void);
    }),
  ).pipe(Sink.as(new Uint8Array()));

  const handle = native({
    stderr: Stream.succeed(new Uint8Array(1024 * 1024)),
    stdout: Stream.fromEffect(Deferred.await(consumed)).pipe(Stream.flatMap(() => input("done"))),
  });

  const wire = observe(host(() => Effect.succeed(handle)));

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const command = ChildProcess.make("test", { stderr });

    expect(yield* remote.streamString(command).pipe(Stream.mkString)).toBe("done");
    expect(bytes).toBe(1024 * 1024);
    expect(wire.bytes()).toBeGreaterThanOrEqual(1024 * 1024);
  }).pipe(Effect.provide(wire.layer), Effect.runPromise);
});

for (const [method, expected] of [
  ["exitCode", 17],
  ["string", "done"],
] as const) {
  test(`${method} reports a stderr read failure while the command is still running`, () => {
    const failure = PlatformError.systemError({
      _tag: "BadResource",
      module: "ChildProcess",
      method: "read",
      pathOrDescriptor: 2,
    });

    const handle = native({ stdout: Stream.never, stderr: Stream.fail(failure) });
    const layer = local.pipe(Layer.provide(host(() => Effect.succeed(handle))));

    return Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;
      const result = yield* remote[method](ChildProcess.make("test")).pipe(Effect.forkScoped);

      yield* Effect.promise(() =>
        expect
          .poll(() => result.pollUnsafe(), { message: "stderr failure did not reach the caller" })
          .toBeDefined(),
      );
      const error = yield* Fiber.join(result).pipe(Effect.flip);

      expect(error.reason).toMatchObject({
        _tag: "RemoteChildProcessSystemError",
        tag: "BadResource",
        pathOrDescriptor: 2,
      });
    }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
  });

  test(`${method} consumes stderr without waiting for a descendant to close it`, () => {
    const consumed = Deferred.makeUnsafe<void>();

    const stderr = Sink.forEach(() => Deferred.succeed(consumed, undefined)).pipe(
      Sink.as(new Uint8Array()),
    );

    const code = ChildProcessSpawner.ExitCode(17);

    const handle = native({
      stderr: input("warning").pipe(Stream.concat(Stream.never)),
      stdout: Stream.fromEffect(Deferred.await(consumed)).pipe(
        Stream.as("done"),
        Stream.encodeText,
      ),
      exitStatus: Deferred.await(consumed).pipe(Effect.as({ _tag: "Exited", code })),
    });

    const layer = local.pipe(Layer.provide(host(() => Effect.succeed(handle))));

    return Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;
      const command = ChildProcess.make("test", { stderr });
      const result = yield* remote[method](command).pipe(Effect.forkScoped);

      yield* Effect.promise(() =>
        expect
          .poll(() => result.pollUnsafe(), { message: "still waiting for stderr EOF" })
          .toBeDefined(),
      );
      expect(yield* Fiber.join(result)).toBe(expected);
    }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
  });
}

test("bulk output batches ready chunks to reduce stream acknowledgements", () => {
  const block = new Uint8Array(1024);
  const stdout = Stream.range(1, 512, 1).pipe(Stream.as(block));
  const wire = observe(host(() => Effect.succeed(native({ stdout }))));

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("test"));

    const count = yield* child.stdout.pipe(
      Stream.map((data) => data.byteLength),
      Stream.runSum,
    );

    expect(count).toBe(512 * block.length);
    expect(wire.acknowledgements()).toBeGreaterThan(0);
    expect(wire.acknowledgements()).toBeLessThan(512);
  }).pipe(Effect.scoped, Effect.provide(wire.layer), Effect.runPromise);
});
