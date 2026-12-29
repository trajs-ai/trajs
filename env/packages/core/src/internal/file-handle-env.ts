import { Clock, Effect, Option } from "effect";

import type { Access, File, FileHandleEnv, SeekMode } from "#/FileHandleEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";
import type { MemoryFile, memoryFiles } from "#/internal/file-system-env.ts";

const handleOf = (path: string, access: Access, file: MemoryFile): File => {
  let position = 0;

  const append = access === "append";
  const writable = access !== "read";

  const reject = (reason: string) => Effect.fail(FileSystemError.failed(path, reason));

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

      const data = file.data;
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
      const current = file.data;
      const start = append ? current.byteLength : position;
      const length = Math.max(current.byteLength, start + incoming.byteLength);
      let next = current;

      if (length > current.byteLength) {
        if (length <= current.buffer.byteLength) {
          next = new Uint8Array(current.buffer, 0, length);
        } else {
          const capacity = Math.max(length, current.byteLength * 2);

          next = new Uint8Array(capacity).subarray(0, length);
          next.set(current);
        }
      }

      next.set(incoming, start);

      file.data = next;
      file.modifiedAt = now;

      if (!append) position = start + incoming.byteLength;
    }),
    truncate: Effect.fnUntraced(function* (length?: number) {
      if (!writable) return yield* reject("The file is not open for writing");

      const size = length ?? 0;

      if (!Number.isInteger(size) || size < 0) {
        return yield* reject("length must be a non-negative integer");
      }

      const now = yield* Clock.currentTimeMillis;
      const current = file.data;
      const next = new Uint8Array(size);

      next.set(current.subarray(0, size));

      file.data = next;
      file.modifiedAt = now;

      if (!append && position > size) position = size;
    }),
  };
};

export const makeMemory = (open: typeof memoryFiles.Service): FileHandleEnv => ({
  open: (path, options) => {
    const access = options?.access ?? "read";

    return open(path, access).pipe(Effect.map((file) => handleOf(path, access, file)));
  },
});
