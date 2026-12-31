import { join } from "node:path";

import { type ProcessHandle } from "@trajs/env/ProcessEnv";
import { type Command, ExitStatus } from "@trajs/env/ProcessTypes";
import { Deferred, Effect, Fiber, FileSystem, Option, Sink, Stream } from "effect";
import { RpcMessage, RpcSerialization } from "effect/rpc";
import { expect, test, vi } from "vite-plus/test";

import { connect, file, sandbox, server } from "./fixtures.ts";

const command = {
  program: "socketfs",
  args: ["--stdio"],
  directory: "/remote",
  environment: { LANG: "C" },
};

test("the server decodes fragmented binary RPC and keeps stdout exclusive to replies until EOF", () =>
  Effect.gen(function* () {
    const env = yield* server(FileSystem.makeNoop({}));
    const handle = yield* env.spawn(command);
    const binary = yield* RpcSerialization.RpcSerialization;
    const codec = binary.makeUnsafe();
    const ping = codec.encode(RpcMessage.constPing);

    if (!(ping instanceof Uint8Array)) throw new Error("Expected a binary ping");

    const pong = yield* Deferred.make<void>();

    const writer = yield* Stream.make(ping.slice(0, 1), ping.slice(1)).pipe(
      Stream.rechunk(1),
      Stream.concat(Stream.fromEffectDrain(Deferred.await(pong))),
      Stream.run(handle.stdin),
      Effect.forkScoped,
    );

    const replies = yield* handle.stdout.pipe(
      Stream.flatMap((bytes) => Stream.fromArray(codec.decode(bytes))),
      Stream.tap(() => Deferred.succeed(pong, undefined)),
      Stream.runFold(
        () => 0,
        (count, message) => {
          expect(message).toEqual(RpcMessage.constPong);

          return count + 1;
        },
      ),
    );

    expect(replies).toBe(1);
    yield* Fiber.join(writer);
    expect(yield* handle.exit).toMatchObject({ code: 0 });
  }).pipe(Effect.provide(RpcSerialization.layerSchemaBinary()), Effect.scoped, Effect.runPromise));

test("one spawn and one stdin run serve each layer scope while stderr drains independently", () =>
  Effect.gen(function* () {
    const drained = yield* Deferred.make<void>();

    const env = yield* server(
      FileSystem.makeNoop({
        realPath: (path) => Deferred.await(drained).pipe(Effect.as("/host/" + path)),
      }),
    );

    const cancel = vi.fn();
    const start = vi.fn();
    const eof = vi.fn();
    const stdoutEnd = vi.fn();
    const stderrEnd = vi.fn();

    const spawn = vi.fn((request: Command) =>
      env.spawn(request).pipe(
        Effect.map(
          (handle) =>
            ({
              stdin: Sink.unwrap(
                Effect.sync(() => {
                  start();

                  return handle.stdin.pipe(Sink.mapEffect(() => Effect.sync(eof)));
                }),
              ),
              stdout: handle.stdout.pipe(Stream.onEnd(Effect.sync(stdoutEnd))),
              stderr: Stream.make(Uint8Array.of(255, 0)).pipe(
                Stream.concat(Stream.fromEffectDrain(Deferred.succeed(drained, undefined))),
                Stream.concat(handle.stderr),
                Stream.onEnd(Effect.sync(stderrEnd)),
              ),
              exit: handle.exit,
              cancel: Effect.sync(cancel).pipe(Effect.andThen(handle.cancel)),
            }) satisfies ProcessHandle,
        ),
      ),
    );

    const session = Effect.gen(function* () {
      const fs = yield* connect({ spawn }, command);

      const paths = yield* Effect.all([fs.realPath("a"), fs.realPath("b")], {
        concurrency: "unbounded",
      });

      expect(paths).toEqual(["/host/a", "/host/b"]);
    }).pipe(Effect.scoped);

    yield* session;
    expect(spawn).toHaveBeenCalledExactlyOnceWith(command);
    expect(start).toHaveBeenCalledOnce();
    expect(eof).toHaveBeenCalledOnce();
    expect(stdoutEnd).toHaveBeenCalledOnce();
    expect(stderrEnd).toHaveBeenCalledOnce();
    yield* session;
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledTimes(2);
    expect(eof).toHaveBeenCalledTimes(2);
    expect(cancel).not.toHaveBeenCalled();
  }).pipe(Effect.scoped, Effect.runPromise));

test("closing one session leaves another session's handles and scoped paths intact", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "shared");
    yield* host.writeFile(path, Uint8Array.of(1, 2));
    const env = yield* server(host);
    const first = yield* connect(env);
    const reader = yield* first.open(path);
    const kept = yield* first.makeTempDirectoryScoped({ directory: root });
    expect([...Option.getOrThrow(yield* reader.readAlloc(1))]).toEqual([1]);

    const removed = yield* Effect.gen(function* () {
      const second = yield* connect(env);
      const other = yield* second.open(path);
      expect(yield* other.seek(0n, "current")).toBe(0n);
      const temp = yield* second.makeTempDirectoryScoped({ directory: root });
      expect(yield* host.exists(temp)).toBe(true);

      return temp;
    }).pipe(Effect.scoped);

    expect(yield* host.exists(removed)).toBe(false);
    expect(yield* host.exists(kept)).toBe(true);
    expect([...Option.getOrThrow(yield* reader.readAlloc(1))]).toEqual([2]);
  }).pipe(Effect.scoped, Effect.runPromise));

test("stdin EOF interrupts an active watch and waits for session resources to close", () =>
  Effect.gen(function* () {
    const eof = yield* Deferred.make<void>();
    const watching = yield* Deferred.make<void>();
    const closing = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    const closeFile = vi.fn();
    const closeTemp = vi.fn();

    const host = FileSystem.makeNoop({
      open: () => Effect.acquireRelease(Effect.succeed(file({})), () => Effect.sync(closeFile)),
      makeTempDirectoryScoped: () =>
        Effect.acquireRelease(Effect.succeed("/tmp/session"), () => Effect.sync(closeTemp)),
      watch: (_, options) =>
        Stream.fromEffectDrain(Effect.sync(() => options?.onReady?.())).pipe(
          Stream.concat(Stream.never),
          Stream.ensuring(
            Deferred.succeed(closing, undefined).pipe(Effect.andThen(Deferred.await(finish))),
          ),
        ),
    });

    const env = yield* server(host, Deferred.await(eof));
    const handle = yield* env.spawn(command);
    const fs = yield* connect({ spawn: () => Effect.succeed(handle) }, command);
    yield* fs.open("held");
    yield* fs.makeTempDirectoryScoped();

    const watch = yield* fs
      .watch("dir", { onReady: () => Deferred.doneUnsafe(watching, Effect.void) })
      .pipe(Stream.runDrain, Effect.forkScoped);

    yield* Deferred.await(watching);
    expect(closeFile).not.toHaveBeenCalled();
    expect(closeTemp).not.toHaveBeenCalled();
    const exit = yield* handle.exit.pipe(Effect.forkScoped);
    yield* Deferred.succeed(eof, undefined);
    yield* Deferred.await(closing);
    expect(exit.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.join(exit);
    expect(closeFile).toHaveBeenCalledOnce();
    expect(closeTemp).toHaveBeenCalledOnce();
    yield* Fiber.await(watch);
  }).pipe(Effect.scoped, Effect.runPromise));

test("an observed process exit cannot discard a reply still buffered on stdout", () =>
  Effect.gen(function* () {
    const env = yield* server(FileSystem.makeNoop({ realPath: () => Effect.succeed("/buffered") }));
    const handle = yield* env.spawn(command);
    const buffered = yield* Deferred.make<void>();
    const observed = yield* Deferred.make<void>();

    const stdout = handle.stdout.pipe(
      Stream.tap(() =>
        Deferred.succeed(buffered, undefined).pipe(Effect.andThen(Deferred.await(observed))),
      ),
      Stream.take(1),
    );

    const exit = Deferred.await(buffered).pipe(
      Effect.andThen(Deferred.succeed(observed, undefined)),
      Effect.as(ExitStatus.cases.ReportedCode.make({ code: 7 })),
    );

    const fs = yield* connect(
      { spawn: () => Effect.succeed({ ...handle, stdout, exit }) },
      command,
    );

    expect(yield* fs.realPath("last")).toBe("/buffered");
  }).pipe(Effect.scoped, Effect.runPromise));
