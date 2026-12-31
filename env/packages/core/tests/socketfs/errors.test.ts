import type { ProcessHandle } from "@trajs/env/ProcessEnv";
import { ProcessError } from "@trajs/env/ProcessError";
import { ExitStatus } from "@trajs/env/ProcessTypes";
import {
  SocketFileSystemConnectionError,
  SocketFileSystemProtocolError,
} from "@trajs/env/socketfs/SocketFileSystemError";
import { Deferred, Effect, FileSystem, Sink, Stream } from "effect";
import { RpcSerialization } from "effect/rpc";
import { expect, test, vi } from "vite-plus/test";

import { connect, file, server } from "./fixtures.ts";

test("spawn failure is a NotSent connect error with the original process cause", () =>
  Effect.gen(function* () {
    const cause = ProcessError.notFound("socketfs");
    const spawn = vi.fn(() => Effect.fail(cause));
    const error = yield* connect({ spawn }).pipe(Effect.flip);
    expect(error).toBeInstanceOf(SocketFileSystemConnectionError);
    expect(error).toMatchObject({ method: "connect", outcome: "NotSent" });
    expect(error.cause).toBe(cause);
    expect(spawn).toHaveBeenCalledOnce();
  }).pipe(Effect.scoped, Effect.runPromise));

test("a failed stdin pump fails the pending call even while stdout stays open", () =>
  Effect.gen(function* () {
    const cause = ProcessError.failed("socketfs", "broken pipe");
    const stopped = yield* Deferred.make<void>();
    const stop = Deferred.succeed(stopped, undefined).pipe(Effect.asVoid);

    const handle: ProcessHandle = {
      stdin: Sink.forEach(() => Effect.fail(cause)),
      stdout: Stream.fromEffectDrain(Deferred.await(stopped)),
      stderr: Stream.empty,
      exit: Deferred.await(stopped).pipe(Effect.as(ExitStatus.cases.Cancelled.make({}))),
      cancel: stop,
    };

    const fs = yield* connect({ spawn: () => Effect.succeed(handle) });
    const error = yield* fs.remove("data").pipe(Effect.flip, Effect.ensuring(stop));
    expect(error).toBeInstanceOf(SocketFileSystemConnectionError);
    expect(error).toMatchObject({ method: "remove", outcome: "Unknown" });
    expect(error.cause).toBe(cause);
  }).pipe(Effect.scoped, Effect.runPromise));

test("exit with no reply reports the original status and an unknown outcome", () =>
  Effect.gen(function* () {
    const sent = yield* Deferred.make<void>();
    const exited = yield* Deferred.make<void>();
    const status = ExitStatus.cases.Signaled.make({ signal: "SIGKILL" });

    const handle: ProcessHandle = {
      stdin: Sink.forEach(() => Deferred.succeed(sent, undefined)),
      stdout: Stream.fromEffectDrain(Deferred.await(exited)),
      stderr: Stream.empty,
      exit: Deferred.await(sent).pipe(
        Effect.andThen(Deferred.succeed(exited, undefined)),
        Effect.as(status),
      ),
      cancel: Effect.void,
    };

    const fs = yield* connect({ spawn: () => Effect.succeed(handle) });
    const error = yield* fs.rename("old", "new").pipe(Effect.flip);
    expect(error).toBeInstanceOf(SocketFileSystemConnectionError);
    expect(error).toMatchObject({ method: "rename", outcome: "Unknown" });
    expect(error.cause).toBe(status);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a lost write reply is never replayed and invalidates all handles in that session", () =>
  Effect.gen(function* () {
    const cause = ProcessError.failed("socketfs", "stdout lost");
    const committed: Array<number> = [];

    const target = file({
      write: (data) =>
        Effect.sync(() => {
          committed.push(...data);

          return data.length;
        }),
    });

    const env = yield* server(FileSystem.makeNoop({ open: () => Effect.succeed(target) }));

    const spawn = vi.fn(() =>
      env.spawn({ program: "socketfs" }).pipe(
        Effect.map((handle) => ({
          ...handle,
          stdout: handle.stdout.pipe(
            Stream.mapEffect((bytes) =>
              committed.length > 0 ? Effect.fail(cause) : Effect.succeed(bytes),
            ),
          ),
        })),
      ),
    );

    const fs = yield* connect({ spawn });
    const writer = yield* fs.open("data", { flag: "a" });
    const other = yield* fs.open("other");
    const error = yield* writer.write(Uint8Array.of(7)).pipe(Effect.flip);
    expect(error).toBeInstanceOf(SocketFileSystemConnectionError);
    expect(error).toMatchObject({ method: "File.write", outcome: "Unknown" });
    expect(error.cause).toBe(cause);
    expect(yield* writer.sync.pipe(Effect.flip)).toMatchObject({
      _tag: "SocketFileSystemConnectionError",
      method: "File.sync",
      outcome: "NotSent",
    });
    expect(yield* other.stat.pipe(Effect.flip)).toMatchObject({
      _tag: "SocketFileSystemConnectionError",
      method: "File.stat",
      outcome: "NotSent",
    });
    expect(yield* fs.exists("data").pipe(Effect.flip)).toMatchObject({
      _tag: "SocketFileSystemConnectionError",
      outcome: "NotSent",
    });
    expect(spawn).toHaveBeenCalledOnce();
    expect(committed).toEqual([7]);
  }).pipe(Effect.scoped, Effect.runPromise));

test.for(["malformed envelope", "invalid result payload"] as const)(
  "%s fails a pending call with a typed protocol error, not a defect",
  (fault) =>
    Effect.gen(function* () {
      const binary = yield* RpcSerialization.RpcSerialization;
      const codec = binary.makeUnsafe();
      const reply = yield* Deferred.make<Uint8Array>();
      const stopped = yield* Deferred.make<void>();
      const stop = Deferred.succeed(stopped, undefined).pipe(Effect.asVoid);

      const handle: ProcessHandle = {
        stdin: Sink.forEach((bytes) =>
          Effect.sync(() => {
            for (const request of codec.decode(bytes)) {
              if (!request || typeof request !== "object" || !("id" in request)) continue;

              const encoded = codec.encode({
                _tag: "Exit",
                requestId: request.id,
                exit: new Uint8Array(),
              });

              if (!(encoded instanceof Uint8Array)) throw new Error("Expected a binary reply");

              if (fault === "malformed envelope") encoded.fill(255);

              Deferred.doneUnsafe(reply, Effect.succeed(encoded));
            }
          }),
        ),
        stdout: Stream.fromEffect(Deferred.await(reply)).pipe(
          Stream.concat(Stream.fromEffectDrain(Deferred.await(stopped))),
        ),
        stderr: Stream.empty,
        exit: Deferred.await(stopped).pipe(Effect.as(ExitStatus.cases.Cancelled.make({}))),
        cancel: stop,
      };

      const fs = yield* connect({ spawn: () => Effect.succeed(handle) });
      const error = yield* fs.realPath("data").pipe(Effect.flip, Effect.ensuring(stop));
      expect(error).toBeInstanceOf(SocketFileSystemProtocolError);
      expect(error).toMatchObject({ method: "realPath", message: expect.stringMatching(/\S/) });
    }).pipe(Effect.provide(RpcSerialization.layerSchemaBinary()), Effect.scoped, Effect.runPromise),
);
