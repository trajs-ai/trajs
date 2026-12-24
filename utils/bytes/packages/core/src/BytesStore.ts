/**
 * Provides object-storage-style binary storage backends.
 *
 * `ByteStore` is a service for storing binary objects by key. It supports
 * random-access reads of stored objects and streaming writes with optional
 * append, along with listing, checking, and removal operations. This module
 * includes store operations, error values, and layers for memory, filesystem,
 * temporary filesystem, standard object stores, and SQL.
 *
 * @stability stable
 */
import {
  Bytes as ByteArray,
  Context,
  Data,
  Effect,
  Formatter,
  Layer,
  Option,
  PlatformError,
  FileSystem,
  Sink,
} from "effect";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";

import { type Bytes, type BytesSink, make, makeFromFile, makeFromUint8Array } from "#/Bytes.ts";
import * as SqlByteStoreInternal from "#/internal/sql-byte-store.ts";
import * as StandardByteStoreInternal from "#/internal/standard-byte-store.ts";

/**
 * Effectful object-storage-style store for binary objects.
 *
 * @stability stable
 * @category models
 */
export interface ByteStore {
  /**
   * Returns a random-access view of the object stored at the specified key.
   *
   * **Gotchas**
   *
   * Fails with a {@link ByteStoreError} when the key does not exist.
   */
  readonly get: (key: string) => Effect.Effect<Bytes<ByteStoreError>, ByteStoreError>;

  /**
   * Returns a sink that writes chunks to the object at the specified key.
   *
   * **Details**
   *
   * The sink emits a {@link Bytes} view of the stored object after all chunks
   * are written. When `append` is `true`, the chunks are appended to the
   * existing object instead of replacing it.
   */
  readonly write: (
    key: string,
    options?: {
      /**
       * Appends to the existing object instead of replacing it.
       *
       * @default false
       */
      readonly append?: boolean;
    },
  ) => BytesSink<ByteStoreError>;

  /**
   * Sets the object at the specified key to the given bytes.
   */
  readonly set: (key: string, value: Uint8Array) => Effect.Effect<void, ByteStoreError>;

  /**
   * Removes the object at the specified key.
   */
  readonly remove: (key: string) => Effect.Effect<void, ByteStoreError>;

  /**
   * Removes all objects from the store.
   */
  readonly clear: Effect.Effect<void, ByteStoreError>;

  /**
   * Removes all objects whose key starts with the specified prefix.
   */
  readonly clearPrefix: (prefix: string) => Effect.Effect<void, ByteStoreError>;

  /**
   * Returns the number of objects in the store.
   */
  readonly size: Effect.Effect<number, ByteStoreError>;

  /**
   * Returns a snapshot of the keys in the store. The order is unspecified.
   */
  readonly keys: Effect.Effect<ReadonlyArray<string>, ByteStoreError>;

  /**
   * Returns true if the store contains an object at the specified key.
   */
  readonly has: (key: string) => Effect.Effect<boolean, ByteStoreError>;

  /**
   * Checks whether the store contains any objects.
   */
  readonly isEmpty: Effect.Effect<boolean, ByteStoreError>;
}

/**
 * Service tag for object-storage-style binary storage.
 *
 * **When to use**
 *
 * Use to access or provide a backend for storing binary objects.
 *
 * @stability stable
 * @category services
 */
export const ByteStore = Context.Service<ByteStore, ByteStore>()("@trajs/bytes/ByteStore");

/**
 * Error raised by {@link ByteStore} operations, including the failed key and
 * cause.
 *
 * @stability stable
 * @category errors
 */
export class ByteStoreError extends Data.TaggedError("ByteStoreError")<{
  key: string | undefined;
  cause: unknown;
}> {
  /**
   * Creates a constructor for a {@link ByteStoreError} associated with the
   * specified key.
   */
  static readonly from = (key: string | undefined) => (cause: unknown) =>
    new ByteStoreError({ key, cause });

  override get message(): string {
    return this.key === undefined
      ? `Failed to read or write the store: ${Formatter.format(this.cause)}`
      : `Failed to read or write '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

const notFound = (key: string): ByteStoreError =>
  ByteStoreError.from(key)(new Error("No bytes are stored at this key"));

/**
 * Minimal contract an object store implements to back a {@link ByteStore}
 * through {@link layerFromStandard}.
 *
 * **Details**
 *
 * `E` is the store's own failure type. {@link layerFromStandard} wraps each
 * failure in a {@link ByteStoreError}, naming the affected key when the
 * operation works on one.
 *
 * @stability stable
 * @category models
 */
export interface StandardByteStore<E = never> {
  /**
   * Returns a {@link Bytes} view of the stored object, or `Option.none()` when
   * the key is absent.
   *
   * **Gotchas**
   *
   * The view must support reads at any position. {@link layerFromStandard}
   * reads single chunks rather than whole objects.
   */
  readonly get: (key: string) => Effect.Effect<Option.Option<Bytes<E>>, E>;

  /**
   * Stores `value` at the key, replacing the bytes stored there before.
   */
  readonly set: (key: string, value: Uint8Array) => Effect.Effect<void, E>;

  /**
   * Removes any object stored at the key.
   */
  readonly remove: (key: string) => Effect.Effect<void, E>;

  /**
   * Returns every stored key that starts with `prefix`. The order is
   * unspecified.
   */
  readonly keys: (prefix: string) => Effect.Effect<ReadonlyArray<string>, E>;
}

/**
 * Options for {@link layerFromStandard}.
 *
 * @stability stable
 * @category models
 */
export interface StandardByteStoreOptions {
  /**
   * Namespace prefix under which chunks and metadata are stored.
   *
   * @default "@trajs/bytes/v1/"
   */
  readonly prefix?: string;

  /**
   * Maximum number of bytes stored in one chunk.
   *
   * @default 32768
   */
  readonly chunkSize?: number;
}

/**
 * Provides a {@link ByteStore} backed by rows in a SQL table.
 *
 * **Details**
 *
 * Creates the table if it does not exist. Each object is stored as a metadata
 * row and one row per chunk, and each write or truncation runs in a
 * transaction.
 *
 * @stability stable
 * @category layers
 */
export const layerSql = (options?: {
  /**
   * Name of the table that stores the rows.
   *
   * @default "trajs_byte_store"
   */
  readonly table?: string;

  /**
   * Maximum number of bytes stored in one chunk.
   *
   * @default 32768
   */
  readonly chunkSize?: number;
}): Layer.Layer<ByteStore, SqlError.SqlError, SqlClient.SqlClient> =>
  Layer.effect(ByteStore, SqlByteStoreInternal.make(options, ByteStoreError.from, notFound));

/**
 * Adapts a {@link StandardByteStore} into a {@link ByteStore} by splitting
 * objects into fixed-size chunks.
 *
 * **Details**
 *
 * Each object lives under the configured prefix at `objects/<encoded key>/`,
 * with a `meta` entry and one `chunk/<index>` entry per chunk.
 *
 * **Gotchas**
 *
 * Throws a `RangeError` when `chunkSize` is not a positive safe integer.
 *
 * A failed write can leave chunks the new value already replaced, because
 * {@link StandardByteStore} has no transaction to roll them back.
 *
 * @stability stable
 * @category layers
 */
export const layerFromStandard = <E>(
  standard: StandardByteStore<E>,
  options?: StandardByteStoreOptions,
): Layer.Layer<ByteStore> =>
  Layer.succeed(ByteStore)(
    StandardByteStoreInternal.make(standard, options, ByteStoreError.from, notFound),
  );

/**
 * Provides a process-local in-memory {@link ByteStore} backed by a `Map`.
 *
 * @stability stable
 * @category layers
 */
export const layerMemory: Layer.Layer<ByteStore> = Layer.sync(ByteStore)(() => {
  const store = new Map<string, Uint8Array>();

  return {
    get: (key) =>
      Effect.suspend(() => {
        const value = store.get(key);

        return value === undefined
          ? Effect.fail(notFound(key))
          : Effect.succeed(makeFromUint8Array(value));
      }),
    write: (key, options) =>
      Sink.collect<Uint8Array>().pipe(
        Sink.mapEffect((chunks) =>
          Effect.sync(() => {
            const incoming = ByteArray.concat(chunks);

            const existing = options?.append ? store.get(key) : undefined;

            const value =
              existing === undefined ? incoming : ByteArray.concat([existing, incoming]);

            store.set(key, value);

            return makeFromUint8Array(value);
          }),
        ),
      ),
    set: (key, value) =>
      Effect.sync(() => {
        store.set(key, value);
      }),
    remove: (key) =>
      Effect.sync(() => {
        store.delete(key);
      }),
    clear: Effect.sync(() => {
      store.clear();
    }),
    clearPrefix: (prefix) =>
      Effect.sync(() => {
        for (const key of store.keys()) {
          if (key.startsWith(prefix)) {
            store.delete(key);
          }
        }
      }),
    size: Effect.sync(() => store.size),
    keys: Effect.sync(() => Array.from(store.keys())),
    has: (key) => Effect.sync(() => store.has(key)),
    isEmpty: Effect.sync(() => store.size === 0),
  };
});

const namePrefix = "key-";

/**
 * Provides a {@link ByteStore} backed by files in the specified root directory.
 *
 * **Details**
 *
 * The root directory is created if needed, and each key is stored as a single
 * percent-encoded file name. Files in the root directory without the `key-`
 * prefix are ignored.
 *
 * **Gotchas**
 *
 * Keys are only guaranteed to be distinct on case-sensitive file systems.
 *
 * @stability stable
 * @category layers
 */
export const layerFileSystem = (
  root: string,
): Layer.Layer<ByteStore, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Layer.effect(
    ByteStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      yield* fs.makeDirectory(root, { recursive: true });

      const fileOf = (key: string): string => `${root}/${namePrefix}${encodeURIComponent(key)}`;

      const keyOf = (name: string): string => decodeURIComponent(name.slice(namePrefix.length));

      const exists = (key: string): Effect.Effect<boolean, ByteStoreError> =>
        fs.exists(fileOf(key)).pipe(Effect.mapError(ByteStoreError.from(key)));

      const removeFile = (key: string): Effect.Effect<void, ByteStoreError> =>
        fs.remove(fileOf(key), { force: true }).pipe(Effect.mapError(ByteStoreError.from(key)));

      const removeFiles = (keys: ReadonlyArray<string>): Effect.Effect<void, ByteStoreError> =>
        Effect.forEach(keys, removeFile, { discard: true });

      const storedKeys = fs.readDirectory(root).pipe(
        Effect.map((names) =>
          names.filter((name) => name.startsWith(namePrefix)).map((name) => keyOf(name)),
        ),
        Effect.mapError(ByteStoreError.from(undefined)),
      );

      const bytesOf = (key: string): Bytes<ByteStoreError> =>
        make({
          length: fs.stat(fileOf(key)).pipe(
            Effect.map((info) => info.size),
            Effect.mapError(ByteStoreError.from(key)),
          ),
          read: (buffer, options) =>
            fs.open(fileOf(key)).pipe(
              Effect.flatMap((file) => makeFromFile(file).read(buffer, options)),
              Effect.scoped,
              Effect.mapError(ByteStoreError.from(key)),
            ),
        });

      return {
        get: (key) =>
          exists(key).pipe(
            Effect.flatMap((found) =>
              found ? Effect.succeed(bytesOf(key)) : Effect.fail(notFound(key)),
            ),
          ),
        write: (key, options) =>
          fs.sink(fileOf(key), { flag: options?.append ? "a" : "w" }).pipe(
            Sink.map(() => bytesOf(key)),
            Sink.mapError(ByteStoreError.from(key)),
          ),
        set: (key, value) =>
          fs.writeFile(fileOf(key), value).pipe(Effect.mapError(ByteStoreError.from(key))),
        remove: removeFile,
        clear: storedKeys.pipe(Effect.flatMap(removeFiles)),
        clearPrefix: (prefix) =>
          storedKeys.pipe(
            Effect.flatMap((keys) => removeFiles(keys.filter((key) => key.startsWith(prefix)))),
          ),
        size: storedKeys.pipe(Effect.map((keys) => keys.length)),
        keys: storedKeys,
        has: exists,
        isEmpty: storedKeys.pipe(Effect.map((keys) => keys.length === 0)),
      };
    }),
  );

/**
 * Provides a {@link ByteStore} backed by a temporary root directory.
 *
 * **Details**
 *
 * The temporary directory is created with the specified prefix and removed
 * when the layer's scope closes.
 *
 * @stability stable
 * @category layers
 */
export const layerTempFileSystem = (
  prefix: string,
): Layer.Layer<ByteStore, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix });

    return layerFileSystem(root);
  }).pipe(Layer.unwrap);
