import { randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path/posix";

import { type FileSystemEnv, FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Clock, Effect, Option, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import type * as Blocks from "#/internal/storage/blocks.ts";
import type * as Entries from "#/internal/storage/entries.ts";

const errorOf = (path: string) => (error: SqlError | FileSystemError) =>
  error instanceof FileSystemError ? error : FileSystemError.failed(path, error);

const normalize = (path: string): Effect.Effect<string, FileSystemError> =>
  path.includes("\0") || !path
    ? Effect.fail(FileSystemError.invalidPath(path))
    : Effect.succeed(resolve("/", path));

export const make = (
  entries: ReturnType<typeof Entries.make>,
  blocks: ReturnType<typeof Blocks.make>,
  transaction: SqlClient["withTransaction"],
) => {
  const requireEntry = Effect.fnUntraced(function* (
    path: string,
    type?: FileSystemTypes.EntryType,
  ) {
    const entry = yield* entries.lookup(path);

    if (!entry) return yield* FileSystemError.notFound(path);

    if (type && entry.type !== type) return yield* FileSystemError.typeMismatch(path, type);

    return entry;
  });

  const parentOf = Effect.fnUntraced(function* (path: string) {
    const parent = dirname(path);
    const entry = yield* entries.lookup(parent);

    if (!entry) return yield* FileSystemError.notFound(path);

    if (entry.type !== "directory") return yield* FileSystemError.typeMismatch(parent, "directory");

    return parent;
  });

  const mutate = (
    path: string,
    run: (path: string) => Effect.Effect<void, FileSystemError | SqlError>,
  ) => normalize(path).pipe(Effect.flatMap(run), transaction, Effect.mapError(errorOf(path)));

  const put = (
    path: string,
    mode: "replace" | "append",
    fill: (
      body: string,
      previous?: Blocks.Cursor,
    ) => Effect.Effect<Blocks.Cursor, SqlError | FileSystemError>,
  ) =>
    mutate(
      path,
      Effect.fnUntraced(function* (path) {
        const existing = yield* entries.lookup(path);

        if (existing?.type === "directory")
          return yield* FileSystemError.typeMismatch(path, "file");

        if (existing && mode === "append") {
          const metadata = yield* fill(existing.body, existing);

          if (metadata.size !== existing.size) {
            yield* entries.update(path, yield* Clock.currentTimeMillis, metadata);
          }

          return;
        }

        const parent = existing ? dirname(path) : yield* parentOf(path);
        const body = randomUUID();
        const metadata = yield* fill(body);

        if (existing) yield* entries.unlink(path);

        yield* entries.file(path, parent, body, yield* Clock.currentTimeMillis, metadata);
      }),
    );

  const write = (path: string, data: Uint8Array) =>
    put(path, "replace", (body) => blocks.insertFile(body, data));

  const append = (path: string, data: Uint8Array) =>
    put(path, "append", (body, cursor) => blocks.insertFile(body, data, cursor));

  const file = (path: string) =>
    normalize(path).pipe(
      Effect.flatMap((path) => requireEntry(path)),
      Effect.filterOrFail(
        (entry) => entry.type === "file",
        () => FileSystemError.typeMismatch(path, "file"),
      ),
      Effect.mapError(errorOf(path)),
    );

  const copy = (source: string, target: string) =>
    put(
      target,
      "replace",
      Effect.fnUntraced(function* (body) {
        const from = yield* file(source);

        if (from.path === resolve("/", target)) return yield* FileSystemError.invalidPath(target);

        yield* blocks.copy(from.body, body);

        return from;
      }),
    );

  const scan = (path: string, needle?: Uint8Array): Stream.Stream<Blocks.Block, FileSystemError> =>
    file(path).pipe(
      Effect.map(({ body, size }) => blocks.scan(body, size, { needle })),
      Stream.unwrap,
      Stream.mapError(errorOf(path)),
    );

  const range = (path: string, start: number, end: number) =>
    file(path).pipe(
      Effect.map(({ body }) => blocks.range(body, start, end)),
      Stream.unwrap,
      Stream.mapError(errorOf(path)),
    );

  const tail = (path: string, count: number) =>
    file(path).pipe(
      Effect.map((entry) => blocks.tail(entry, count)),
      Stream.unwrap,
      Stream.mapError(errorOf(path)),
    );

  const walk = (path: string, type?: FileSystemTypes.EntryType, depth?: number, size?: string) =>
    requireEntry(path).pipe(
      Effect.as(entries.walk(path, type, depth, size)),
      Stream.unwrap,
      Stream.mapError(errorOf(path)),
    );

  const move = (from: string, to: string, overwrite = true) =>
    mutate(
      from,
      Effect.fnUntraced(function* (source) {
        const target = yield* normalize(to);

        const entry = yield* requireEntry(source);

        if (source === "/" || target.startsWith(source + "/"))
          return yield* FileSystemError.invalidPath(to);

        if (source === target) return;

        const existing = yield* entries.lookup(target);

        if (existing) {
          if (!overwrite || entry.type !== existing.type || existing.type === "directory")
            return yield* FileSystemError.alreadyExists(to);

          yield* entries.unlink(target);
        }

        const parent = yield* parentOf(target);

        yield* entries.rename(source, target, parent);
      }),
    );

  const fs: FileSystemEnv.FileSystemEnv = {
    stat: (path) =>
      normalize(path).pipe(
        Effect.flatMap((path) => requireEntry(path)),
        Effect.map(({ type, size, modified }) => ({
          type,
          size,
          modifiedAt: Option.some(new Date(modified)),
        })),
        Effect.mapError(errorOf(path)),
      ),
    readDirectory: (path) =>
      normalize(path).pipe(
        Effect.flatMap((path) => requireEntry(path, "directory")),
        Effect.flatMap((entry) => entries.children(entry.path)),
        Effect.map((rows) => rows.map(({ path, type }) => ({ name: basename(path), type }))),
        Effect.mapError(errorOf(path)),
      ),
    makeDirectory: (path, options) =>
      mutate(
        path,
        Effect.fnUntraced(function* (path) {
          const now = yield* Clock.currentTimeMillis;
          const paths = options?.recursive ? path.split("/").slice(1) : [path];
          let current = "/";

          for (const part of paths) {
            current = resolve(current, part);
            const entry = yield* entries.lookup(current);

            if (entry) {
              if (!options?.recursive) return yield* FileSystemError.alreadyExists(path);

              if (entry.type !== "directory")
                return yield* FileSystemError.typeMismatch(current, "directory");

              continue;
            }

            const parent = options?.recursive ? dirname(current) : yield* parentOf(current);

            yield* entries.directory(current, parent, now);
          }
        }),
      ),
    remove: (path, options) =>
      mutate(
        path,
        Effect.fnUntraced(function* (path) {
          if (path === "/") return yield* FileSystemError.invalidPath(path);

          const entry = yield* requireEntry(path);

          if (entry.type === "directory" && !options?.recursive) {
            if (yield* entries.hasChildren(path))
              return yield* FileSystemError.directoryNotEmpty(path);
          }

          yield* entries.remove(path);
        }),
      ),
    rename: (from, to) => move(from, to, false),
    read: (path) => scan(path).pipe(Stream.map(({ data }) => data)),
    write,
  };

  const metadata = (path: string) =>
    file(path).pipe(Effect.map(({ size, lines }) => ({ size, lines })));

  return { fs, metadata, scan, range, walk, copy, move, tail, append };
};
