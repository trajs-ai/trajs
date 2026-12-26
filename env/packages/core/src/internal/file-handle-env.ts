import { Effect, Match, Option, Stream } from "effect";

import type { Access, File, FileHandleEnv, SeekMode } from "#/FileHandleEnv.ts";
import { FileSystemEnv } from "#/FileSystemEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";

const handleOf = (fs: FileSystemEnv, path: string, access: Access): File => {
  let position = 0;

  const append = access === "append";
  const writable = access !== "read";

  const reject = (reason: string) => Effect.fail(FileSystemError.failed(path, reason));
  const content = () => fs.read(path).pipe(Stream.mkUint8Array);

  return {
    seek: Effect.fnUntraced(function* (offset: number, from: SeekMode) {
      const next = from === "start" ? offset : position + offset;

      if (next < 0) return yield* reject("Cannot seek before the start of the file");

      position = next;
    }),
    read: Effect.fnUntraced(function* (size: number) {
      if (!Number.isInteger(size) || size < 0) {
        return yield* reject("size must be a non-negative integer");
      }

      const data = yield* content();
      const end = Math.min(position + size, data.byteLength);

      if (end <= position) return Option.none<Uint8Array>();

      const chunk = data.slice(position, end);

      position = end;

      return Option.some(chunk);
    }),
    write: Effect.fnUntraced(function* (incoming: Uint8Array) {
      if (!writable) return yield* reject("The file is not open for writing");

      const current = yield* content();
      const start = append ? current.byteLength : position;
      const next = new Uint8Array(Math.max(current.byteLength, start + incoming.byteLength));

      next.set(current);
      next.set(incoming, start);

      yield* fs.write(path, next);

      if (!append) position = start + incoming.byteLength;
    }),
    truncate: Effect.fnUntraced(function* (length?: number) {
      if (!writable) return yield* reject("The file is not open for writing");

      const size = length ?? 0;

      if (!Number.isInteger(size) || size < 0) {
        return yield* reject("length must be a non-negative integer");
      }

      const current = yield* content();
      const next = new Uint8Array(size);

      next.set(current.subarray(0, Math.min(size, current.byteLength)));

      yield* fs.write(path, next);

      if (!append && position > size) position = size;
    }),
  };
};

export const makeMemory: Effect.Effect<FileHandleEnv, never, FileSystemEnv> = Effect.gen(
  function* () {
    const fs = yield* FileSystemEnv;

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

        const ready = Match.value(access).pipe(
          Match.when("write", () => create(path)),
          Match.when("append", () =>
            requireFile(path).pipe(
              Effect.catchReason("FileSystemError", "FileSystemNotFound", () => create(path)),
            ),
          ),
          Match.orElse(() => requireFile(path)),
        );

        return ready.pipe(Effect.as(handleOf(fs, path, access)));
      },
    };
  },
);
