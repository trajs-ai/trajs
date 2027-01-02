import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Deferred, Effect, Exit, Fiber, Layer, PlatformError, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { expect, test } from "vite-plus/test";

import { connect, control, host, native } from "./fixtures.ts";

const command = { command: "test", args: [], options: {} };

const pending = Effect.gen(function* () {
  const client = yield* control;
  const connection = yield* connect(yield* RemoteSocket.Stdio);
  const spawn = client.spawn({ ticket: connection.ticket, command, pipes: [] });

  return { ...connection, client, spawn };
});

test("two simultaneous claims start exactly one process owned by the session", () => {
  let starts = 0;
  let releases = 0;

  return Effect.gen(function* () {
    const { spawn, client, ticket } = yield* pending;

    const results = yield* Effect.all([Effect.result(spawn), Effect.result(spawn)], {
      concurrency: "unbounded",
    });

    const winner = results.find((result) => result._tag === "Success");
    const loser = results.find((result) => result._tag === "Failure");

    if (!winner || !loser) throw new Error("Expected one successful claim and one rejection");

    expect(starts).toBe(1);
    expect(loser.failure.reason._tag).toBe("RemoteChildProcessBadArgument");
    expect(Redacted.value(winner.success.id)).not.toBe(Redacted.value(ticket));
    expect(yield* client["process.isRunning"](winner.success)).toBe(true);
    expect(releases).toBe(0);
    yield* client.close(winner.success);
    expect(releases).toBe(1);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.acquireRelease(
          Effect.sync(() => {
            starts++;

            return native();
          }),
          () =>
            Effect.sync(() => {
              releases++;
            }),
        ),
      ),
    ),
    Effect.runPromise,
  );
});

test("a failed native spawn still consumes its ticket", () => {
  let attempts = 0;

  return Effect.gen(function* () {
    const { spawn } = yield* pending;

    expect((yield* Effect.flip(spawn)).reason._tag).toBe("RemoteChildProcessSystemError");
    expect((yield* Effect.flip(spawn)).reason._tag).toBe("RemoteChildProcessBadArgument");
    expect(attempts).toBe(1);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.failSync(() => {
          attempts++;

          return PlatformError.systemError({ _tag: "NotFound", module: "test", method: "spawn" });
        }),
      ),
    ),
    Effect.runPromise,
  );
});

test("an unclaimed ticket expires after 30 seconds while an active session survives", () =>
  Effect.gen(function* () {
    const active = yield* pending;
    const stale = yield* pending;

    yield* TestClock.adjust("29 seconds");
    const handle = yield* active.spawn;
    yield* TestClock.adjust("2 seconds");

    expect((yield* Effect.flip(stale.spawn)).reason._tag).toBe("RemoteChildProcessBadArgument");
    expect(yield* active.client["process.isRunning"](handle)).toBe(true);
    yield* active.client.close(handle);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() => Effect.succeed(native())).pipe(Layer.provideMerge(TestClock.layer())),
    ),
    Effect.runPromise,
  ));

test("a disconnected pending socket cannot be claimed", () =>
  Effect.gen(function* () {
    const { spawn, disconnect, serving } = yield* pending;

    yield* disconnect;
    expect(Exit.hasDies(yield* Fiber.await(serving))).toBe(false);
    expect((yield* Effect.flip(spawn)).reason._tag).toBe("RemoteChildProcessBadArgument");
  }).pipe(
    Effect.scoped,
    Effect.provide(host(() => Effect.die("unexpected spawn"))),
    Effect.runPromise,
  ));

test("disconnect during startup releases acquired resources even when spawn is suspended", () => {
  const started = Deferred.makeUnsafe<void>();
  const released = Deferred.makeUnsafe<void>();

  return Effect.gen(function* () {
    const { spawn, disconnect } = yield* pending;
    const claim = yield* spawn.pipe(Effect.forkScoped);

    yield* Deferred.await(started);
    yield* disconnect;
    yield* Deferred.await(released);
    const result = yield* Fiber.await(claim);

    expect(Exit.isFailure(result)).toBe(true);
    expect(Exit.hasDies(result)).toBe(false);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.gen(function* () {
          yield* Effect.addFinalizer(() => Deferred.succeed(released, undefined));
          yield* Deferred.succeed(started, undefined);

          return yield* Effect.never;
        }),
      ),
    ),
    Effect.runPromise,
  );
});

test("disconnect releases only its own session even when two handles have the same pid", () => {
  let releases = 0;

  return Effect.gen(function* () {
    const first = yield* pending;
    const second = yield* pending;
    const a = yield* first.spawn;
    const b = yield* second.spawn;

    expect(a.pid).toBe(b.pid);
    expect(Redacted.value(a.id)).not.toBe(Redacted.value(b.id));
    yield* first.disconnect;
    expect(Exit.hasDies(yield* Fiber.await(first.serving))).toBe(false);
    expect(releases).toBe(1);
    const error = yield* first.client["process.isRunning"](a).pipe(Effect.flip);

    expect(error.reason._tag).toBe("RemoteChildProcessInvalidHandle");
    expect(yield* second.client["process.isRunning"](b)).toBe(true);
    yield* second.client.close(b);
    expect(releases).toBe(2);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(native()), () =>
          Effect.sync(() => {
            releases++;
          }),
        ),
      ),
    ),
    Effect.runPromise,
  );
});

test("close cannot acknowledge a successful release when native cleanup fails", () =>
  Effect.gen(function* () {
    const { spawn, client } = yield* pending;
    const handle = yield* spawn;
    const result = yield* Effect.result(client.close(handle));

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { _tag: "RemoteChildProcessSpawnerError" },
    });
  }).pipe(
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(native()), () => Effect.die("cleanup failed")),
      ),
    ),
    Effect.runPromise,
  ));

test("concurrent close waits for the same finalizer and later close is idempotent", () => {
  const closing = Deferred.makeUnsafe<void>();
  const finish = Deferred.makeUnsafe<void>();
  let releases = 0;

  return Effect.gen(function* () {
    const { spawn, client } = yield* pending;
    const handle = yield* spawn;
    const first = yield* client.close(handle).pipe(Effect.forkScoped);

    yield* Deferred.await(closing);

    const second = yield* Effect.sleep("1 millis").pipe(
      Effect.andThen(client.close(handle)),
      Effect.forkScoped({ startImmediately: true }),
    );

    yield* TestClock.adjust("1 millis");
    expect(first.pollUnsafe()).toBeUndefined();
    expect(second.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.joinAll([first, second]);
    yield* client.close(handle);

    expect(releases).toBe(1);
    expect((yield* Effect.flip(client["process.kill"](handle))).reason._tag).toBe(
      "RemoteChildProcessInvalidHandle",
    );
  }).pipe(
    Effect.ensuring(Deferred.succeed(finish, undefined)),
    Effect.scoped,
    Effect.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(native()), () =>
          Effect.gen(function* () {
            releases++;
            yield* Deferred.succeed(closing, undefined);
            yield* Deferred.await(finish);
          }),
        ),
      ).pipe(Layer.provideMerge(TestClock.layer())),
    ),
    Effect.runPromise,
  );
});
