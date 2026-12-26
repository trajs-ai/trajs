import { Clock, Effect, Match, Option, Stream } from "effect";

import type { Access, File, FileHandleEnv, SeekMode } from "#/FileHandleEnv.ts";
import { FileSystemEnv } from "#/FileSystemEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";
import { type MemoryFile, memoryFiles } from "#/internal/file-system-env.ts";

const handleOf = (fs: FileSystemEnv, path: string, access: Access, file?: MemoryFile): File => {
  let position = 0;

  const append = access === "append";
  const writable = access !== "read";

  const reject = (reason: string) => Effect.fail(FileSystemError.failed(path, reason));

  const content = () => fs.read(path).pipe(Stream.mkUint8Array);

  const save = (data: Uint8Array, now: number) => {
    if (!file) return fs.write(path, data);

    file.data = data;
    file.modifiedAt = now;

    return Effect.void;
  };

  return {
    seek: Effect.fnUntraced(function* (offset: number, from: SeekMode) {
      const next = from === "start" ? offset : position + offset;

      if (!Number.isSafeInteger(next) || next < 0) return yield* reject("Invalid seek position");

      position = next;
    }),
    read: Effect.fnUntraced(function* (size: number) {
      if (!Number.isInteger(size) || size < 0) {
        return yield* reject("size must be a non-negative integer");
      }

      const data = file ? file.data : yield* content();
      const end = Math.min(position + size, data.byteLength);

      if (end <= position) return Option.none<Uint8Array>();

      const chunk = data.slice(position, end);

      position = end;

      return Option.some(chunk);
    }),
    write: Effect.fnUntraced(function* (incoming: Uint8Array) {
      if (!writable) return yield* reject("The file is not open for writing");

      if (!incoming.length) return;

      const now = yield* Clock.currentTimeMillis;
      const current = file ? file.data : yield* content();
      const start = append ? current.byteLength : position;
      const length = Math.max(current.byteLength, start + incoming.byteLength);
      let next = current;

      if (!file || length > current.byteLength) {
        if (file && length <= current.buffer.byteLength) {
          next = new Uint8Array(current.buffer, 0, length);
        } else {
          const capacity = file ? Math.max(length, current.byteLength * 2) : length;

          next = new Uint8Array(capacity).subarray(0, length);
          next.set(current);
        }
      }

      next.set(incoming, start);

      yield* save(next, now);

      if (!append) position = start + incoming.byteLength;
    }),
    truncate: Effect.fnUntraced(function* (length?: number) {
      if (!writable) return yield* reject("The file is not open for writing");

      const size = length ?? 0;

      if (!Number.isInteger(size) || size < 0) {
        return yield* reject("length must be a non-negative integer");
      }

      const now = yield* Clock.currentTimeMillis;
      const current = file ? file.data : yield* content();
      const next = new Uint8Array(size);

      next.set(current.subarray(0, Math.min(size, current.byteLength)));

      yield* save(next, now);

      if (!append && position > size) position = size;
    }),
  };
};

export const makeMemory: Effect.Effect<FileHandleEnv, never, FileSystemEnv> = Effect.gen(
  function* () {
    const fs = yield* FileSystemEnv;
    const open = memoryFiles.get(fs);

    const requireFile = (path: string) =>
      fs
        .stat(path)
        .pipe(
          Effect.flatMap((info) =>
            info.type === "file"
              ? Effect.void
              : Effect.fail(FileSystemError.typeMismatch(path, "file")),
          ),
        );

    const create = (path: string) => fs.write(path, new Uint8Array(0));

    return {
      open: (path, options) => {
        const access = options?.access ?? "read";

        if (open) {
          return open(path, access).pipe(Effect.map((file) => handleOf(fs, path, access, file)));
        }

        const ready = Match.value(access).pipe(
          Match.when("write", () => create(path)),
          Match.when("append", () =>
            requireFile(path).pipe(
              Effect.catchReason("FileSystemError", "FileSystemNotFound", () => create(path)),
            ),
          ),
          Match.orElse(() => requireFile(path)),
        );

        return ready.pipe(Effect.map(() => handleOf(fs, path, access)));
      },
    };
  },
);
