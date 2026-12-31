import { join } from "node:path";

import {
  ByteSize,
  Deferred,
  Effect,
  FileSystem,
  Option,
  PlatformError,
  Predicate,
  Stream,
} from "effect";
import { RpcSerialization } from "effect/rpc";
import { expect, test, vi } from "vite-plus/test";

import { client, connect, file, sandbox, server } from "./fixtures.ts";

const frameSize = 16 * 1024 * 1024;

const checkBytes = (bytes: Buffer, chunkSize: number) =>
  Stream.runFold(
    () => 0,
    (offset, chunk: Uint8Array) => {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(chunkSize);
      expect(bytes.subarray(offset, offset + chunk.length).equals(chunk)).toBe(true);

      return offset + chunk.length;
    },
  );

test("a 16 MiB host batch must span multiple frames even when each element fits", () =>
  Effect.gen(function* () {
    const half = frameSize / 2;
    const bytes = Buffer.alloc(frameSize, 1);
    bytes.fill(2, half);

    const host = FileSystem.makeNoop({
      stream: (_, options) => {
        const size = Math.min(options?.chunkSize ?? half, half);

        const batch = Array.from({ length: Math.ceil(frameSize / size) }, (_, i) =>
          bytes.subarray(i * size, (i + 1) * size),
        );

        return Stream.fromArray(batch);
      },
    });

    const env = yield* server(host);
    const handle = yield* env.spawn({ program: "socketfs" });
    const binary = yield* RpcSerialization.RpcSerialization;
    const codec = binary.makeUnsafe();
    let frames = 0;

    const stdout = handle.stdout.pipe(
      Stream.tap((data) =>
        Effect.sync(() => {
          for (const message of codec.decode(data)) {
            if (Predicate.isTagged(message, "Chunk")) frames++;
          }
        }),
      ),
    );

    const fs = yield* connect({ spawn: () => Effect.succeed({ ...handle, stdout }) });
    const total = yield* fs.stream("batch", { chunkSize: half }).pipe(checkBytes(bytes, half));

    expect(total).toBe(frameSize);
    expect(frames).toBeGreaterThanOrEqual(2);
  }).pipe(Effect.provide(RpcSerialization.layerSchemaBinary()), Effect.scoped, Effect.runPromise));

test("writeFile, readFile and stream preserve bytes beyond a complete binary frame", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "large");
    const fs = yield* client(host);
    const bytes = Buffer.alloc(frameSize + 37);

    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >>> 16)) & 255;

    yield* fs.writeFile(path, bytes);
    expect(bytes.equals(yield* host.readFile(path))).toBe(true);
    expect(bytes.equals(yield* fs.readFile(path))).toBe(true);

    const total = yield* fs
      .stream(path, { chunkSize: bytes.length })
      .pipe(checkBytes(bytes, frameSize - 1));

    expect(total).toBe(bytes.length);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a directory listing larger than one frame preserves every name and entry type in order", () =>
  Effect.gen(function* () {
    const prefix = "x".repeat(248);
    const names = Array.from({ length: 68000 }, (_, i) => prefix + i);

    const entries: Array<FileSystem.DirectoryEntry> = names.map((name, i) => ({
      name,
      type: i % 2 ? "Directory" : "File",
    }));

    const host = FileSystem.makeNoop({
      readDirectory: () => Effect.succeed(names),
      readDirectoryEntries: () => Effect.succeed(entries),
    });

    const fs = yield* client(host);
    const listing = yield* fs.readDirectory("large");
    expect(listing).toHaveLength(names.length);
    expect(listing.findIndex((name, i) => name !== names[i])).toBe(-1);
    const result = yield* fs.readDirectoryEntries("large");
    expect(result).toHaveLength(entries.length);
    expect(
      result.findIndex(({ name, type }, i) => name !== names[i] || type !== entries[i].type),
    ).toBe(-1);
  }).pipe(Effect.scoped, Effect.runPromise));

test("stream honors byte offsets, the final partial chunk and a zero-length range", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const fs = yield* client(host);
    const path = join(root, "range");
    yield* host.writeFile(path, Uint8Array.of(0, 1, 2, 3, 4, 5, 6));

    const bytes = yield* fs
      .stream(path, { offset: ByteSize.bytes(2), chunkSize: 2, bytesToRead: 3n })
      .pipe(
        Stream.tap((chunk) => Effect.sync(() => expect(chunk.length).toBeLessThanOrEqual(2))),
        Stream.mkUint8Array,
      );

    expect(bytes).toEqual(Uint8Array.of(2, 3, 4));
    expect(yield* fs.stream(path, { bytesToRead: 0 }).pipe(Stream.runHead)).toEqual(Option.none());
  }).pipe(Effect.scoped, Effect.runPromise));

test("taking the first bytes cancels an unfinished host stream without closing the session", () =>
  Effect.gen(function* () {
    const closed = yield* Deferred.make<void>();
    const first = Uint8Array.of(255, 0);

    const host = FileSystem.makeNoop({
      stream: () =>
        Stream.make(first).pipe(
          Stream.concat(Stream.never),
          Stream.ensuring(Deferred.succeed(closed, undefined)),
        ),
      realPath: () => Effect.succeed("/alive"),
    });

    const fs = yield* client(host);
    expect(yield* fs.stream("live").pipe(Stream.runHead)).toEqual(Option.some(first));
    yield* Deferred.await(closed);
    expect(yield* fs.realPath(".")).toBe("/alive");
  }).pipe(Effect.scoped, Effect.runPromise));

test("the client encodes UTF-8 and decodes the requested encoding without a host text API", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "text");

    const fs = yield* client({
      ...host,
      writeFileString: () => Effect.die("unexpected host encoder"),
      readFileString: () => Effect.die("unexpected host decoder"),
    });

    const text = "文件\0🙂";
    yield* fs.writeFileString(path, text);
    expect(Buffer.from(text).equals(yield* host.readFile(path))).toBe(true);
    yield* host.writeFile(path, Uint8Array.of(0x2d, 0x4e, 0x87, 0x65));
    expect(yield* fs.readFileString(path, "utf-16le")).toBe("中文");
  }).pipe(Effect.scoped, Effect.runPromise));

test.for(["sink", "writeFile"] as const)(
  "%s opens even for empty input so append, truncate and exclusive create still apply",
  (operation) =>
    Effect.gen(function* () {
      const { host, root } = yield* sandbox;
      const fs = yield* client(host);
      const path = join(root, "empty");

      const empty = (flag: FileSystem.OpenFlag) =>
        operation === "sink"
          ? Stream.empty.pipe(Stream.run(fs.sink(path, { flag })))
          : fs.writeFile(path, new Uint8Array(), { flag });

      yield* empty("wx");
      expect(yield* host.exists(path)).toBe(true);
      yield* host.writeFileString(path, "keep");
      expect(yield* empty("wx").pipe(Effect.flip)).toMatchObject({
        reason: { _tag: "AlreadyExists" },
      });
      yield* empty("a");
      expect(yield* host.readFileString(path)).toBe("keep");
      yield* empty("w");
      expect((yield* host.stat(path)).size).toBe(0n);
    }).pipe(Effect.scoped, Effect.runPromise),
);

test("sink starts writing before upstream completes and closes one handle after the last short write", () =>
  Effect.gen(function* () {
    const first = yield* Deferred.make<void>();
    const close = vi.fn();
    const received: Array<number> = [];

    const target = file({
      write: Effect.fnUntraced(function* (bytes) {
        received.push(bytes[0]);
        yield* Deferred.succeed(first, undefined);

        return 1;
      }),
    });

    const open = vi.fn(() =>
      Effect.acquireRelease(Effect.succeed(target), () => Effect.sync(close)),
    );

    const fs = yield* client(FileSystem.makeNoop({ open }));

    const source = Stream.make(Uint8Array.of(0, 255)).pipe(
      Stream.concat(Stream.fromEffect(Deferred.await(first).pipe(Effect.as(Uint8Array.of(1, 2))))),
    );

    yield* source.pipe(Stream.run(fs.sink("data", { flag: "a", mode: 0o640 })));
    expect(open).toHaveBeenCalledExactlyOnceWith("data", { flag: "a", mode: 0o640 });
    expect(received).toEqual([0, 255, 1, 2]);
    expect(close).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("a failed write stops the upload, closes the handle and retains descriptor error details", () =>
  Effect.gen(function* () {
    const reason = {
      _tag: "BadResource",
      module: "FileSystem",
      method: "write",
      pathOrDescriptor: 17,
      syscall: "write",
      description: "descriptor is read-only",
    } as const;

    const write = vi.fn(() => Effect.fail(PlatformError.systemError(reason)));
    const close = vi.fn();

    const host = FileSystem.makeNoop({
      open: () => Effect.acquireRelease(Effect.succeed(file({ write })), () => Effect.sync(close)),
    });

    const fs = yield* client(host);

    const error = yield* Stream.make(Uint8Array.of(1), Uint8Array.of(2)).pipe(
      Stream.run(fs.sink("data")),
      Effect.flip,
    );

    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({ reason });
    expect(write).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("writeFile keeps one open instance across bounded short writes and closes it before returning", () =>
  Effect.gen(function* () {
    const data = Buffer.alloc(frameSize + 1, 0xab);
    data[0] = 1;
    data[frameSize] = 2;
    const closed = vi.fn();
    let offset = 0;

    const target = file({
      write: (chunk) =>
        Effect.sync(() => {
          expect(chunk.length).toBeGreaterThan(0);
          expect(chunk.length).toBeLessThan(frameSize);
          expect(data.subarray(offset, offset + chunk.length).equals(chunk)).toBe(true);
          const count = offset === 0 ? 1 : chunk.length;
          offset += count;

          return count;
        }),
    });

    const open = vi.fn(() =>
      Effect.acquireRelease(Effect.succeed(target), () => Effect.sync(closed)),
    );

    const fs = yield* client(FileSystem.makeNoop({ open }));
    yield* fs.writeFile("out", data, { flag: "wx", mode: 0o600 });
    expect(open).toHaveBeenCalledExactlyOnceWith("out", { flag: "wx", mode: 0o600 });
    expect(offset).toBe(data.length);
    expect(closed).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("oversized read and readAlloc requests stay bounded on the host, even at EOF", () =>
  Effect.gen(function* () {
    const sizes: Array<number> = [];

    const target = file({
      read: (buffer) =>
        Effect.sync(() => {
          sizes.push(buffer.length);

          return 0;
        }),
      readAlloc: (size) =>
        Effect.sync(() => {
          sizes.push(size);

          return Option.none();
        }),
    });

    const fs = yield* client(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));
    const handle = yield* fs.open("empty");
    const bytes = new Uint8Array(frameSize + 1);
    expect(yield* handle.read(bytes)).toBe(0);
    expect(yield* handle.readAlloc(bytes.length)).toEqual(Option.none());
    expect(sizes).toHaveLength(2);

    for (const size of sizes) {
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThan(frameSize);
    }
  }).pipe(Effect.scoped, Effect.runPromise));

test("a late read failure follows delivered bytes and leaves other calls usable", () =>
  Effect.gen(function* () {
    const consumed = yield* Deferred.make<void>();

    const failure = PlatformError.systemError({
      _tag: "UnexpectedEof",
      module: "FileSystem",
      method: "read",
      pathOrDescriptor: 9,
    });

    const host = FileSystem.makeNoop({
      stream: () =>
        Stream.make(Uint8Array.of(7)).pipe(
          Stream.concat(Stream.fromEffectDrain(Deferred.await(consumed))),
          Stream.concat(Stream.fail(failure)),
        ),
      realPath: () => Effect.succeed("/host"),
    });

    const fs = yield* client(host);

    const error = yield* fs.stream("data").pipe(
      Stream.runForEach(
        Effect.fnUntraced(function* (bytes) {
          expect(bytes).toEqual(Uint8Array.of(7));
          expect(yield* fs.realPath(".")).toBe("/host");
          yield* Deferred.succeed(consumed, undefined);
        }),
      ),
      Effect.flip,
    );

    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({
      reason: { _tag: "UnexpectedEof", method: "read", pathOrDescriptor: 9 },
    });
    expect(yield* fs.realPath(".")).toBe("/host");
  }).pipe(Effect.scoped, Effect.runPromise));
