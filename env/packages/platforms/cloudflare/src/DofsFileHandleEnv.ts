import type { SQLiteWorkspaceProvider } from "@cloudflare/computer";
import { FileHandleEnv } from "@trajs/env";
import { Effect, Layer, Option } from "effect";

import { errorOf } from "#/internal/file-system-error.ts";

const flags = {
  read: "r",
  write: "w+",
  append: "a+",
  readWrite: "r+",
} as const;

const isNonNegativeInteger = (value: number) => Number.isSafeInteger(value) && value >= 0;

export const make = (provider: SQLiteWorkspaceProvider): FileHandleEnv.FileHandleEnv => ({
  open: Effect.fnUntraced(function* (path, options) {
    const access = options?.access ?? "read";
    const append = access === "append";
    const failed = errorOf(path);
    const run = <A>(f: () => A) => Effect.try({ try: f, catch: failed });
    const reject = (cause: Error) => Effect.fail(failed(cause));

    let closed = false;
    let position = 0;

    const fd = yield* Effect.acquireRelease(
      run(() => provider.openSync(path, flags[access])),
      (fd) =>
        Effect.sync(() => {
          closed = true;
          provider.closeSync(fd);
        }),
    );

    const checkOpen = Effect.suspend(() =>
      closed ? reject(new Error("The file is closed")) : Effect.void,
    );

    const checkWritable = checkOpen.pipe(
      Effect.andThen(() =>
        access === "read" ? reject(new Error("The file is not open for writing")) : Effect.void,
      ),
    );

    return {
      seek: Effect.fnUntraced(function* (offset, from) {
        yield* checkOpen;

        const next = from === "start" ? offset : position + offset;

        if (!isNonNegativeInteger(next)) {
          return yield* reject(new RangeError("Invalid seek position"));
        }

        position = next;
      }),
      read: Effect.fnUntraced(function* (size) {
        yield* checkOpen;

        if (!isNonNegativeInteger(size)) {
          return yield* reject(new RangeError("size must be a non-negative integer"));
        }

        const data = yield* run(() => provider.readRangeSync(path, position, size));

        if (data.byteLength === 0) return Option.none<Uint8Array>();

        position += data.byteLength;

        return Option.some(data);
      }),
      write: Effect.fnUntraced(function* (data) {
        yield* checkWritable;

        if (data.byteLength === 0) return;

        const written = yield* run(() =>
          provider.writeSync(fd, data, 0, data.byteLength, position),
        );

        if (!append) position += written;
      }),
      truncate: Effect.fnUntraced(function* (length = 0) {
        yield* checkWritable;

        if (!isNonNegativeInteger(length)) {
          return yield* reject(new RangeError("length must be a non-negative integer"));
        }

        yield* run(() => provider.ftruncateSync(fd, length));

        if (!append && position > length) position = length;
      }),
    } satisfies FileHandleEnv.File;
  }),
});

export const layer = (
  provider: SQLiteWorkspaceProvider,
): Layer.Layer<FileHandleEnv.FileHandleEnv> =>
  Layer.succeed(FileHandleEnv.FileHandleEnv, make(provider));
