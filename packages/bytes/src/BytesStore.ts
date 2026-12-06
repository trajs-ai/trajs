import { Context, Data, Effect, Formatter, Layer, PlatformError, FileSystem, Sink } from "effect";

import { type Bytes, type BytesSink, make, makeFromFile, makeFromUint8Array } from "#/Bytes.ts";

export interface ByteStore {
  readonly get: (key: string) => Effect.Effect<Bytes<ByteStoreError>, ByteStoreError>;

  readonly write: (key: string) => BytesSink<ByteStoreError>;

  readonly set: (key: string, value: Uint8Array) => Effect.Effect<void, ByteStoreError>;

  readonly remove: (key: string) => Effect.Effect<void, ByteStoreError>;

  readonly clear: Effect.Effect<void, ByteStoreError>;

  readonly clearPrefix: (prefix: string) => Effect.Effect<void, ByteStoreError>;

  readonly size: Effect.Effect<number, ByteStoreError>;

  readonly keys: Effect.Effect<ReadonlyArray<string>, ByteStoreError>;

  readonly has: (key: string) => Effect.Effect<boolean, ByteStoreError>;

  readonly isEmpty: Effect.Effect<boolean, ByteStoreError>;
}

export const ByteStore = Context.Service<ByteStore, ByteStore>()("@trajs/bytes/ByteStore");

export class ByteStoreError extends Data.TaggedError("ByteStoreError")<{
  key: string | undefined;
  cause: unknown;
}> {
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

const concatChunks = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return bytes;
};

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
    // A key holds one buffer, so the sink collects the chunks it is written and
    // joins them once.
    write: (key) =>
      Sink.collect<Uint8Array>().pipe(
        Sink.mapEffect((chunks) =>
          Effect.sync(() => {
            const value = concatChunks(chunks);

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

// A stored value is one file. Names carry the key under a prefix, so an empty
// key, `.` and `..` never name the directory itself, and files the store did not
// write are left alone.
const namePrefix = "key-";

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
          // No handle outlives the call, so a read opens the file for itself.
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
        write: (key) =>
          fs.sink(fileOf(key)).pipe(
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

// The directory goes with the scope of the layer.
export const layerTempFileSystem = (
  prefix: string,
): Layer.Layer<ByteStore, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix });

    return layerFileSystem(root);
  }).pipe(Layer.unwrap);
