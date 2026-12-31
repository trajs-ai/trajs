import { Cause, Deferred, Effect, Exit, Fiber, FileSystem, Stream } from "effect";
import { expect, test, vi } from "vite-plus/test";

import { client, file, sandbox } from "./fixtures.ts";

test("unscoped temporary files and directories survive session shutdown", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const options = { directory: root, prefix: "session-", suffix: ".tmp" };

    const { permanent, directory } = yield* Effect.gen(function* () {
      const fs = yield* client(host);
      const permanent = yield* fs.makeTempFile(options);
      const directory = yield* fs.makeTempDirectory(options);

      return { permanent, directory };
    }).pipe(Effect.scoped);

    expect(yield* host.exists(permanent)).toBe(true);
    expect(yield* host.exists(directory)).toBe(true);
  }).pipe(Effect.scoped, Effect.runPromise));

test("nested scopes remove only their own temporary resources, including on failure", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const fs = yield* client(host);
    const options = { directory: root, prefix: "session-", suffix: ".tmp" };

    const scoped = yield* Effect.gen(function* () {
      const outer = yield* fs.makeTempDirectoryScoped(options);
      expect(yield* host.exists(outer)).toBe(true);

      const failure = yield* Effect.gen(function* () {
        const inner = yield* fs.makeTempFileScoped({ ...options, directory: outer });
        expect(inner.endsWith(".tmp")).toBe(true);
        expect(yield* host.exists(inner)).toBe(true);

        return yield* Effect.fail({ path: inner });
      }).pipe(Effect.scoped, Effect.flip);

      if (!("path" in failure)) return yield* failure;

      expect(yield* host.exists(failure.path)).toBe(false);
      expect(yield* host.exists(outer)).toBe(true);

      return outer;
    }).pipe(Effect.scoped);

    expect(yield* host.exists(scoped)).toBe(false);
  }).pipe(Effect.scoped, Effect.runPromise));

test("an open that finishes after caller interruption closes once while the session is still live", () =>
  Effect.gen(function* () {
    const acquiring = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    const released = yield* Deferred.make<void>();
    const close = vi.fn(() => Deferred.succeed(released, undefined));

    const acquire = Deferred.succeed(acquiring, undefined).pipe(
      Effect.andThen(Deferred.await(finish)),
      Effect.as(file({})),
    );

    const host = FileSystem.makeNoop({
      open: () => Effect.acquireRelease(acquire, close),
      realPath: () => Effect.succeed("/alive"),
    });

    const fs = yield* client(host);
    const opening = yield* fs.open("slow").pipe(Effect.forkScoped);
    yield* Deferred.await(acquiring);

    const interrupt = yield* Fiber.interrupt(opening).pipe(
      Effect.forkScoped({ startImmediately: true }),
    );

    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.join(interrupt);
    const exit = yield* Fiber.await(opening);
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    yield* Deferred.await(released);
    expect(yield* fs.realPath(".")).toBe("/alive");
    expect(close).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("watch is lazy, announces registration before any event and releases on early completion", () =>
  Effect.gen(function* () {
    const installing = yield* Deferred.make<void>();
    const register = yield* Deferred.make<void>();
    const ready = yield* Deferred.make<void>();
    const closed = yield* Deferred.make<void>();
    const order: Array<string | FileSystem.WatchEvent> = [];

    const events: Array<FileSystem.WatchEvent> = [
      { _tag: "Create", path: "sub/a" },
      { _tag: "Update", path: "sub/a" },
      { _tag: "Remove", path: "sub/a" },
    ];

    const host = FileSystem.makeNoop({
      watch: (path, options) =>
        Stream.unwrap(
          Effect.gen(function* () {
            expect(path).toBe("root");
            expect(options?.recursive).toBe(true);
            yield* Deferred.succeed(installing, undefined);
            yield* Deferred.await(register);
            order.push("registered");
            options?.onReady?.();
            yield* Deferred.await(ready);

            return Stream.fromArray(events).pipe(
              Stream.concat(Stream.never),
              Stream.ensuring(Deferred.succeed(closed, undefined)),
            );
          }),
        ),
    });

    const fs = yield* client(host);

    const watch = fs.watch("root", {
      recursive: true,
      onReady: () => {
        order.push("ready");
        Deferred.doneUnsafe(ready, Effect.void);
      },
    });

    expect(yield* Deferred.isDone(installing)).toBe(false);

    const reader = yield* watch.pipe(
      Stream.take(3),
      Stream.runForEach((event) => Effect.sync(() => order.push(event))),
      Effect.forkScoped,
    );

    yield* Deferred.await(installing);
    expect(order).toEqual([]);
    yield* Deferred.succeed(register, undefined);
    yield* Fiber.join(reader);
    yield* Deferred.await(closed);
    expect(order).toEqual(["registered", "ready", ...events]);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a failed watch registration never invokes onReady", () =>
  Effect.gen(function* () {
    const fs = yield* client(FileSystem.makeNoop({}));
    const onReady = vi.fn();
    const error = yield* fs.watch("missing", { onReady }).pipe(Stream.runDrain, Effect.flip);
    expect(error).toMatchObject({ reason: { _tag: "NotFound", pathOrDescriptor: "missing" } });
    expect(onReady).not.toHaveBeenCalled();
  }).pipe(Effect.scoped, Effect.runPromise));
