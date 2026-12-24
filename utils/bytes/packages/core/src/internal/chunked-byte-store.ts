import { ByteSize, Effect, Sink, Stream } from "effect";

import { make as makeBytes } from "#/Bytes.ts";
import type { ByteStore, ByteStoreError } from "#/BytesStore.ts";

const defaultChunkSize = 32 * 1024;
const metadataSize = 16;
export const metadataIndex = -1;

interface ChunkStore<E> {
  readonly read: (
    key: string,
    index: number,
    offset: number,
    size: number,
  ) => Effect.Effect<{ readonly length: number; readonly value: Uint8Array } | undefined, E>;
  readonly set: (key: string, index: number, value: Uint8Array) => Effect.Effect<void, E>;
  readonly truncate: (key: string, count: number) => Effect.Effect<void, E>;
  readonly withTransaction?: <A>(
    key: string,
    effect: Effect.Effect<A, ByteStoreError>,
  ) => Effect.Effect<A, ByteStoreError>;
}

interface ObjectMetadata {
  readonly length: number;
  readonly chunkSize: number;
}

const encodeMetadata = (metadata: ObjectMetadata): Uint8Array => {
  const bytes = new Uint8Array(metadataSize);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(0, BigInt(metadata.length));
  view.setBigUint64(8, BigInt(metadata.chunkSize));

  return bytes;
};

const decodeMetadata = (bytes: Uint8Array): ObjectMetadata | undefined => {
  if (bytes.length !== metadataSize) return undefined;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getBigUint64(0);
  const chunkSize = view.getBigUint64(8);

  if (length > BigInt(Number.MAX_SAFE_INTEGER) || chunkSize === 0n) return undefined;

  if (chunkSize > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;

  return { length: Number(length), chunkSize: Number(chunkSize) };
};

export const make = <E>(
  chunks: ChunkStore<E>,
  configuredChunkSize: number = defaultChunkSize,
  fromError: typeof ByteStoreError.from,
  notFound: (key: string) => ByteStoreError,
): Pick<ByteStore, "get" | "write" | "set"> => {
  if (!Number.isSafeInteger(configuredChunkSize) || configuredChunkSize <= 0) {
    throw new RangeError("chunkSize must be a positive safe integer");
  }

  const mapError = (key: string) => Effect.mapError(fromError(key));

  const readMetadata = (key: string) =>
    Effect.gen(function* () {
      const row = yield* chunks.read(key, metadataIndex, 0, metadataSize).pipe(mapError(key));

      if (row === undefined) return undefined;

      const metadata = row.length === metadataSize ? decodeMetadata(row.value) : undefined;

      if (metadata === undefined) {
        return yield* fromError(key)(new Error("Invalid object metadata"));
      }

      return metadata;
    });

  const readChunk = (key: string, index: number, length: number, offset: number, size: number) =>
    Effect.gen(function* () {
      const row = yield* chunks.read(key, index, offset, size).pipe(mapError(key));

      if (row === undefined || row.length !== length || row.value.length !== size) {
        return yield* fromError(key)(new Error(`Invalid chunk ${index}`));
      }

      return row.value;
    });

  const bytesOf = (key: string, { length, chunkSize }: ObjectMetadata) =>
    makeBytes({
      length: Effect.succeed(ByteSize.bytes(length)),
      read: (buffer, options) =>
        Effect.gen(function* () {
          const position =
            options?.position === undefined
              ? 0n
              : ByteSize.toBigInt(ByteSize.fromInputUnsafe(options.position));

          if (position >= BigInt(length) || buffer.length === 0) return 0;

          const start = Number(position);
          const count = Math.min(buffer.length, length - start);
          let copied = 0;

          while (copied < count) {
            const absolute = start + copied;
            const index = Math.floor(absolute / chunkSize);
            const offset = absolute % chunkSize;
            const expectedLength = Math.min(chunkSize, length - index * chunkSize);
            const take = Math.min(count - copied, expectedLength - offset);
            const bytes = yield* readChunk(key, index, expectedLength, offset, take);

            buffer.set(bytes, copied);
            copied += take;
          }

          return copied;
        }),
    });

  const writeStream = (key: string, append: boolean, stream: Stream.Stream<Uint8Array>) =>
    Effect.gen(function* () {
      const existing = append ? yield* readMetadata(key) : undefined;
      const chunkSize = existing?.chunkSize ?? configuredChunkSize;
      const initialLength = existing?.length ?? 0;
      let index = Math.floor(initialLength / chunkSize);
      let used = initialLength % chunkSize;
      let buffer: Uint8Array | undefined;

      yield* stream.pipe(
        Stream.runForEach((input) =>
          Effect.gen(function* () {
            let offset = 0;

            while (offset < input.length) {
              if (buffer === undefined) {
                buffer = new Uint8Array(chunkSize);

                if (used > 0) {
                  buffer.set(yield* readChunk(key, index, used, 0, used));
                }
              }

              const take = Math.min(chunkSize - used, input.length - offset);
              buffer.set(input.subarray(offset, offset + take), used);
              used += take;
              offset += take;

              if (used === chunkSize) {
                yield* chunks.set(key, index, buffer).pipe(mapError(key));
                index++;
                buffer = undefined;
                used = 0;
              }
            }
          }),
        ),
      );

      const length = index * chunkSize + used;

      if (existing !== undefined && length === initialLength) return bytesOf(key, existing);

      if (!Number.isSafeInteger(length)) {
        return yield* fromError(key)(new Error("Object length exceeds the safe integer range"));
      }

      if (buffer !== undefined) {
        yield* chunks.set(key, index, buffer.slice(0, used)).pipe(mapError(key));
      }

      const metadata = { length, chunkSize };

      yield* chunks.set(key, metadataIndex, encodeMetadata(metadata)).pipe(mapError(key));

      if (!append) {
        yield* chunks.truncate(key, Math.ceil(length / chunkSize)).pipe(mapError(key));
      }

      return bytesOf(key, metadata);
    });

  const write: ByteStore["write"] = (key, options) =>
    Sink.make<Uint8Array>()((stream) => {
      const effect = writeStream(key, options?.append ?? false, stream);

      return chunks.withTransaction?.(key, effect) ?? effect;
    });

  return {
    get: (key) =>
      readMetadata(key).pipe(
        Effect.flatMap((metadata) =>
          metadata === undefined
            ? Effect.fail(notFound(key))
            : Effect.succeed(bytesOf(key, metadata)),
        ),
      ),
    write,
    set: (key, value) => Stream.make(value).pipe(Stream.run(write(key)), Effect.asVoid),
  };
};
