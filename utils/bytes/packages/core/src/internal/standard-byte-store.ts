import { ByteSize, Effect, Option } from "effect";

import { readExactly } from "#/Bytes.ts";
import type {
  ByteStore,
  ByteStoreError,
  StandardByteStore,
  StandardByteStoreOptions,
} from "#/BytesStore.ts";
import * as Chunked from "#/internal/chunked-byte-store.ts";

const defaultPrefix = "@trajs/bytes/v1/";
const chunkPath = "chunk/";
const metadataPath = "meta";

export const make = <E>(
  standard: StandardByteStore<E>,
  options: StandardByteStoreOptions | undefined,
  fromError: typeof ByteStoreError.from,
  notFound: (key: string) => ByteStoreError,
): ByteStore => {
  const prefix = options?.prefix ?? defaultPrefix;
  const namespace = prefix.endsWith("/") ? prefix : `${prefix}/`;
  const objectsPrefix = `${namespace}objects/`;
  const objectPrefixOf = (key: string): string => `${objectsPrefix}${encodeURIComponent(key)}/`;
  const metadataKeyOf = (key: string): string => `${objectPrefixOf(key)}${metadataPath}`;

  const chunkKeyOf = (key: string, index: number): string =>
    index === Chunked.metadataIndex
      ? metadataKeyOf(key)
      : `${objectPrefixOf(key)}${chunkPath}${index}`;

  const mapError = (key: string | undefined) => Effect.mapError(fromError(key));

  const chunks = Chunked.make<E>(
    {
      read: (key, index, offset, size) =>
        Effect.gen(function* () {
          const entry = yield* standard.get(chunkKeyOf(key, index));

          if (Option.isNone(entry)) return undefined;

          const length = Number(ByteSize.toBigInt(yield* entry.value.length));
          const value = yield* readExactly(entry.value, size, { position: offset });

          return { length, value: Option.getOrElse(value, () => new Uint8Array(0)) };
        }),
      set: (key, index, value) => standard.set(chunkKeyOf(key, index), value),
      truncate: (key, count) =>
        Effect.gen(function* () {
          const prefix = `${objectPrefixOf(key)}${chunkPath}`;
          const keys = yield* standard.keys(prefix);

          for (const storedKey of keys) {
            const index = Number(storedKey.slice(prefix.length));

            if (Number.isSafeInteger(index) && index >= count) {
              yield* standard.remove(storedKey);
            }
          }
        }),
    },
    options?.chunkSize,
    fromError,
    notFound,
  );

  const objectKeys = (key: string): Effect.Effect<ReadonlyArray<string>, ByteStoreError> =>
    standard.keys(objectPrefixOf(key)).pipe(mapError(key));

  const removeObject = (key: string): Effect.Effect<void, ByteStoreError> =>
    objectKeys(key).pipe(
      Effect.flatMap((keys) =>
        Effect.forEach(keys, (storedKey) => standard.remove(storedKey).pipe(mapError(key)), {
          discard: true,
        }),
      ),
    );

  const storedKeys: Effect.Effect<ReadonlyArray<string>, ByteStoreError> = standard
    .keys(objectsPrefix)
    .pipe(
      mapError(undefined),
      Effect.map((keys) => {
        const result: Array<string> = [];

        for (const storedKey of keys) {
          const relative = storedKey.slice(objectsPrefix.length);
          const marker = `/${metadataPath}`;
          const markerIndex = relative.length - marker.length;

          if (markerIndex < 0 || relative.slice(markerIndex) !== marker) continue;

          const encodedKey = relative.slice(0, markerIndex);

          if (encodedKey.includes("/")) continue;

          try {
            result.push(decodeURIComponent(encodedKey));
          } catch {
            continue;
          }
        }

        return result;
      }),
    );

  return {
    ...chunks,
    remove: removeObject,
    clear: standard.keys(namespace).pipe(
      mapError(undefined),
      Effect.flatMap((keys) =>
        Effect.forEach(keys, (key) => standard.remove(key).pipe(mapError(undefined)), {
          discard: true,
        }),
      ),
    ),
    clearPrefix: (logicalPrefix) =>
      storedKeys.pipe(
        Effect.flatMap((keys) =>
          Effect.forEach(
            keys.filter((key) => key.startsWith(logicalPrefix)),
            removeObject,
            { discard: true },
          ),
        ),
      ),
    size: storedKeys.pipe(Effect.map((keys) => keys.length)),
    keys: storedKeys,
    has: (key) => standard.get(metadataKeyOf(key)).pipe(mapError(key), Effect.map(Option.isSome)),
    isEmpty: storedKeys.pipe(Effect.map((keys) => keys.length === 0)),
  };
};
