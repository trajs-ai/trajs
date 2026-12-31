import { join } from "node:path";

import { Deferred, Effect, Fiber, FileSystem, Option, PlatformError, Scope, Exit } from "effect";
import { expect, test, vi } from "vite-plus/test";

import { client, file, sandbox } from "./fixtures.ts";

test("each open has its own cursor and still addresses the same file after rename", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "data");
    const moved = join(root, "moved");
    yield* host.writeFile(path, Uint8Array.of(0, 1, 2, 255));
    const fs = yield* client(host);
    const first = yield* fs.open(path, { flag: "r+" });
    const second = yield* fs.open(path);

    yield* host.rename(path, moved);
    yield* host.writeFileString(path, "replacement");
    expect(yield* first.seek(3n, "start")).toBe(3n);
    expect(yield* first.seek(-1n, "current")).toBe(2n);
    const positioned = yield* first.readAlloc(2, { position: 1n });
    expect([...Option.getOrThrow(positioned)]).toEqual([1, 2]);
    expect([...Option.getOrThrow(yield* second.readAlloc(1))]).toEqual([0]);

    const bytes = new Uint8Array(6).fill(42);
    expect(yield* first.read(bytes.subarray(1, 5))).toBe(2);
    expect(bytes).toEqual(Uint8Array.of(42, 2, 255, 42, 42, 42));
    expect(yield* first.read(bytes)).toBe(0);
    expect(yield* first.readAlloc(1)).toEqual(Option.none());
    expect(yield* first.read(bytes, { position: 3n })).toBe(1);
    expect(bytes).toEqual(Uint8Array.of(255, 2, 255, 42, 42, 42));
    expect(yield* first.seek(0n, "current")).toBe(4n);

    yield* first.truncate(1);
    expect(yield* first.seek(0n, "current")).toBe(1n);
    expect((yield* second.stat).size).toBe(1n);
    expect(yield* host.readFileString(path)).toBe("replacement");
  }).pipe(Effect.scoped, Effect.runPromise));

test("append writes go to EOF without moving the read cursor", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "data");
    yield* host.writeFile(path, Uint8Array.of(1, 2, 3));
    const fs = yield* client(host);
    const handle = yield* fs.open(path, { flag: "a+" });
    yield* handle.seek(1n, "start");
    expect(yield* handle.write(Uint8Array.of(4))).toBe(1);
    yield* handle.writeAll(Uint8Array.of(5, 6));
    expect(yield* handle.seek(0n, "current")).toBe(1n);
    expect([...Option.getOrThrow(yield* handle.readAlloc(1))]).toEqual([2]);
    expect([...(yield* host.readFile(path))]).toEqual([1, 2, 3, 4, 5, 6]);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a short read returns immediately and the next read can still produce data", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "data");
    yield* host.writeFile(path, Uint8Array.of(1, 2, 3));
    const source = yield* host.open(path);

    const target = file({
      read: (buffer, options) => source.read(buffer.subarray(0, 1), options),
      readAlloc: (size, options) => source.readAlloc(Math.min(1, size), options),
    });

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("data");
    const buffer = new Uint8Array(3).fill(42);
    expect(yield* handle.read(buffer)).toBe(1);
    expect(buffer).toEqual(Uint8Array.of(1, 42, 42));
    expect([...Option.getOrThrow(yield* handle.readAlloc(3))]).toEqual([2]);
    expect([...Option.getOrThrow(yield* handle.readAlloc(3))]).toEqual([3]);
    expect(yield* handle.readAlloc(3)).toEqual(Option.none());
  }).pipe(Effect.scoped, Effect.runPromise));

test("a rejected seek preserves the cursor and returns the host's BadArgument", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const fs = yield* client(host);
    const handle = yield* fs.open(join(root, "data"), { flag: "w+" });
    const offset = 2n ** 54n + 1n;
    expect(yield* handle.seek(offset, "start")).toBe(offset);
    const error = yield* handle.seek(-offset - 1n, "current").pipe(Effect.flip);
    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({ reason: { _tag: "BadArgument", method: "seek" } });
    expect(yield* handle.seek(0n, "current")).toBe(offset);
  }).pipe(Effect.scoped, Effect.runPromise));

test("write returns a short count, while writeAll resumes at the first unwritten byte", () =>
  Effect.gen(function* () {
    const writes: Array<Uint8Array> = [];

    const target = file({
      write: (data) =>
        Effect.sync(() => {
          writes.push(data.slice());

          return Math.min(2, data.length);
        }),
    });

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("data", { flag: "w" });
    const data = Uint8Array.of(99, 0, 255, 2, 3, 4, 99).subarray(1, 6);
    expect(yield* handle.write(data)).toBe(2);
    yield* handle.writeAll(data);
    yield* handle.writeAll(new Uint8Array());
    expect(writes).toEqual([data, data, data.slice(2), data.slice(4)]);
  }).pipe(Effect.scoped, Effect.runPromise));

test("zero progress after a partial write fails writeAll without retrying", () =>
  Effect.gen(function* () {
    const write = vi
      .fn<FileSystem.File["write"]>()
      .mockReturnValueOnce(Effect.succeed(1))
      .mockReturnValueOnce(Effect.succeed(0))
      .mockReturnValue(Effect.die("retried a zero write"));

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(file({ write })) }));
    const handle = yield* fs.open("data", { flag: "w" });
    const error = yield* handle.writeAll(Uint8Array.of(1, 2)).pipe(Effect.flip);
    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({ reason: { _tag: "WriteZero" } });
    expect(write).toHaveBeenCalledTimes(2);
  }).pipe(Effect.scoped, Effect.runPromise));

test.for([
  ["write", 4],
  ["truncate", "truncate"],
  ["seek", "seek"],
  ["read", "read"],
  ["readAlloc", "read"],
] as const)(
  "%s waits for the entire writeAll while another open of the same file can proceed",
  ([operation, expected]) =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const resume = yield* Deferred.make<void>();
      const order: Array<number | string> = [];
      const read = Effect.sync(() => order.push("read"));

      const target = file({
        write: Effect.fnUntraced(function* (data) {
          order.push(data[0]);

          if (order.length === 1) {
            yield* Deferred.succeed(started, undefined);
            yield* Deferred.await(resume);
          }

          return 1;
        }),
        truncate: () => Effect.sync(() => order.push("truncate")).pipe(Effect.asVoid),
        seek: (offset) => Effect.sync(() => order.push("seek")).pipe(Effect.as(offset)),
        read: () => read.pipe(Effect.as(0)),
        readAlloc: () => read.pipe(Effect.as(Option.none())),
      });

      const sibling = file({ seek: (offset) => Effect.succeed(offset) });

      const open = vi
        .fn<FileSystem.FileSystem["open"]>()
        .mockReturnValueOnce(Effect.succeed(target))
        .mockReturnValueOnce(Effect.succeed(sibling));

      const fs = yield* client(FileSystem.makeNoop({ open }));
      const handle = yield* fs.open("data", { flag: "r+" });
      const other = yield* fs.open("data", { flag: "r+" });
      const first = yield* handle.writeAll(Uint8Array.of(1, 2, 3)).pipe(Effect.forkScoped);
      yield* Deferred.await(started);

      const pending = {
        write: handle.write(Uint8Array.of(4)).pipe(Effect.map((count) => expect(count).toBe(1))),
        truncate: handle.truncate(0),
        seek: handle.seek(0n, "start").pipe(Effect.asVoid),
        read: handle.read(new Uint8Array(1)).pipe(Effect.asVoid),
        readAlloc: handle.readAlloc(1).pipe(Effect.asVoid),
      };

      const second = yield* pending[operation].pipe(Effect.forkScoped({ startImmediately: true }));
      expect(yield* other.seek(7n, "start")).toBe(7n);
      expect(order).toEqual([1]);
      yield* Deferred.succeed(resume, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);
      expect(order).toEqual([1, 2, 3, expected]);
    }).pipe(Effect.scoped, Effect.runPromise),
);

test("sync waits for a pending write and for the host sync to finish", () =>
  Effect.gen(function* () {
    const writing = yield* Deferred.make<void>();
    const written = yield* Deferred.make<void>();
    const syncing = yield* Deferred.make<void>();
    const flushed = yield* Deferred.make<void>();
    const order: Array<string> = [];

    const target = file({
      write: Effect.fnUntraced(function* () {
        yield* Deferred.succeed(writing, undefined);
        yield* Deferred.await(written);
        order.push("write");

        return 1;
      }),
      sync: Effect.gen(function* () {
        order.push("sync");
        yield* Deferred.succeed(syncing, undefined);
        yield* Deferred.await(flushed);
      }),
    });

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("data", { flag: "w" });
    const writer = yield* handle.writeAll(Uint8Array.of(1, 2)).pipe(Effect.forkScoped);
    yield* Deferred.await(writing);
    const sync = yield* handle.sync.pipe(Effect.forkScoped({ startImmediately: true }));
    yield* Deferred.succeed(written, undefined);
    yield* Deferred.await(syncing);
    expect(order).toEqual(["write", "write", "sync"]);
    expect(sync.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(flushed, undefined);
    yield* Fiber.join(sync);
    yield* Fiber.join(writer);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a successful write can be followed by a host sync failure without replay", () =>
  Effect.gen(function* () {
    const reason = {
      _tag: "Unknown",
      module: "FileSystem",
      method: "sync",
      syscall: "fsync",
      pathOrDescriptor: 17,
      description: "I/O error",
    } as const;

    const write = vi.fn(() => Effect.succeed(1));
    const sync = vi.fn(() => Effect.fail(PlatformError.systemError(reason)));
    const target = file({ write, sync: Effect.suspend(sync) });
    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("data", { flag: "a" });
    expect(yield* handle.write(Uint8Array.of(7))).toBe(1);
    expect(sync).not.toHaveBeenCalled();
    const error = yield* handle.sync.pipe(Effect.flip);
    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({ reason });
    expect(sync).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("a stalled positioned read does not block another positioned read on the same handle", () =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const resume = yield* Deferred.make<void>();

    const read = Effect.fnUntraced(function* (options?: FileSystem.File.ReadOptions) {
      if (options?.position === 0n) {
        yield* Deferred.succeed(started, undefined);
        yield* Deferred.await(resume);
      }

      return Uint8Array.of(Number(options?.position));
    });

    const target = file({
      readAlloc: (_, options) => read(options).pipe(Effect.asSome),
      read: (buffer, options) =>
        read(options).pipe(
          Effect.map((bytes) => {
            buffer.set(bytes);

            return bytes.length;
          }),
        ),
    });

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("data");
    const first = yield* handle.readAlloc(1, { position: 0n }).pipe(Effect.forkScoped);
    yield* Deferred.await(started);
    const buffer = new Uint8Array(1);
    expect(yield* handle.read(buffer, { position: 7n })).toBe(1);
    expect(buffer[0]).toBe(7);
    yield* Deferred.succeed(resume, undefined);
    expect(yield* Fiber.join(first)).toEqual(Option.some(Uint8Array.of(0)));
  }).pipe(Effect.scoped, Effect.runPromise));

test("scope release closes once, rejects stale handles and leaves a later open usable", () =>
  Effect.gen(function* () {
    const close = vi.fn();
    const write = vi.fn(() => Effect.succeed(1));

    const host = FileSystem.makeNoop({
      open: () => Effect.acquireRelease(Effect.succeed(file({ write })), () => Effect.sync(close)),
    });

    const fs = yield* client(host);
    const scope = yield* Scope.make();
    const old = yield* fs.open("data", { flag: "w" }).pipe(Scope.provide(scope));
    expect(close).not.toHaveBeenCalled();
    yield* Scope.close(scope, Exit.void);
    yield* Scope.close(scope, Exit.void);
    expect(close).toHaveBeenCalledOnce();

    const current = yield* fs.open("data", { flag: "w" });
    expect(yield* old.write(Uint8Array.of(1)).pipe(Effect.flip)).toMatchObject({
      reason: { _tag: "BadResource" },
    });
    expect(yield* current.write(Uint8Array.of(2))).toBe(1);
    expect(write).toHaveBeenCalledExactlyOnceWith(Uint8Array.of(2));
  }).pipe(Effect.scoped, Effect.runPromise));
