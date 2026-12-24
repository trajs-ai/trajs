/**
 * Random-access byte sources and the options that address them.
 *
 * {@link Bytes} reads any byte range on demand, and {@link make},
 * {@link readExact}, and {@link concat} build and combine sources.
 *
 * @stability stable
 */
import { ByteSize, Effect, FileSystem, Option, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

/**
 * Runtime type identifier for {@link Bytes} values.
 *
 * @stability stable
 * @category type IDs
 */
export const BytesTypeId = "~trajs/bytes/Bytes";

/**
 * Options for a single read from a {@link Bytes}.
 *
 * @stability stable
 * @category models
 */
export interface ReadOptions {
  /**
   * Byte offset the read starts at.
   *
   * @default 0n
   */
  readonly position?: ByteSize.Input;
}

/**
 * Options for streaming a {@link Bytes} as chunks.
 *
 * @stability stable
 * @category models
 */
export interface StreamOptions {
  /**
   * Byte offset the stream starts at.
   *
   * @default 0n
   */
  readonly offset?: ByteSize.Input;

  /**
   * Number of bytes the stream emits before ending, or the rest of the source
   * when omitted.
   */
  readonly bytesToRead?: ByteSize.Input;

  /**
   * Maximum number of bytes in each emitted chunk.
   *
   * @default "64 KiB"
   */
  readonly chunkSize?: ByteSize.Input;
}

/**
 * Random-access source of bytes addressed by absolute position.
 *
 * @stability stable
 * @category models
 */
export interface Bytes<out E = never, out R = never> {
  readonly [BytesTypeId]: typeof BytesTypeId;

  /**
   * Total number of bytes in the source.
   */
  readonly length: Effect.Effect<ByteSize.ByteSize, E, R>;

  /**
   * Fills `buffer` from `position` and returns the byte count, or `0` at the end
   * of the source.
   */
  readonly read: (buffer: Uint8Array, options?: ReadOptions) => Effect.Effect<number, E, R>;

  /**
   * Allocates up to `size` bytes at `position`, or `Option.none()` at the end of
   * the source.
   */
  readonly readAlloc: (
    size: ByteSize.Input,
    options?: ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, E, R>;

  /**
   * Emits the selected byte range in chunks.
   */
  readonly stream: (options?: StreamOptions) => Stream.Stream<Uint8Array, E, R>;
}

/**
 * {@link Sink} that collects byte chunks into a {@link Bytes} view.
 *
 * @stability stable
 * @category models
 */
export type BytesSink<E = never, R = never> = Sink.Sink<Bytes<E, R>, Uint8Array, Uint8Array, E, R>;

const defaultChunkSize = ByteSize.kibibytes(64);

const toByteSize = (input: ByteSize.Input): ByteSize.ByteSize => ByteSize.fromInputUnsafe(input);

const toNumberOr = (size: ByteSize.ByteSize, fallback: number): number =>
  Option.getOrElse(ByteSize.toNumber(size), () => fallback);

/**
 * Creates a {@link Bytes} from a length and a read operation.
 *
 * **Details**
 *
 * `readAlloc` and `stream` derive from the supplied `read`.
 *
 * **Example** (Deriving allocation reads)
 *
 * ```ts
 * import { Bytes } from "@trajs/bytes";
 * import { ByteSize, Effect, Option } from "effect";
 *
 * const data = Uint8Array.from([7, 8, 9]);
 *
 * const source = Bytes.make({
 *   length: Effect.succeed(ByteSize.bytes(data.length)),
 *   read: (buffer, options) => {
 *     const position = options?.position === undefined ? 0 : Number(options.position);
 *     const taken = data.subarray(position, position + buffer.length);
 *     buffer.set(taken);
 *     return Effect.succeed(taken.length);
 *   },
 * });
 *
 * const head = await Effect.runPromise(source.readAlloc(2));
 * Option.isSome(head) && Array.from(head.value) // => [7, 8]
 * ```
 *
 * @stability stable
 * @category constructors
 */
export const make = <E = never, R = never>(bytes: {
  readonly length: Effect.Effect<ByteSize.ByteSize, E, R>;
  readonly read: (buffer: Uint8Array, options?: ReadOptions) => Effect.Effect<number, E, R>;
}): Bytes<E, R> => {
  const readAlloc = (
    size: ByteSize.Input,
    options?: ReadOptions,
  ): Effect.Effect<Option.Option<Uint8Array>, E, R> =>
    Effect.suspend(() => {
      const buffer = new Uint8Array(ByteSize.toNumberUnsafe(toByteSize(size)));

      return bytes
        .read(buffer, options)
        .pipe(
          Effect.map((read) =>
            read === 0
              ? Option.none()
              : Option.some(read === buffer.length ? buffer : buffer.subarray(0, read)),
          ),
        );
    });

  const stream = ({ offset, bytesToRead, chunkSize = defaultChunkSize }: StreamOptions = {}) => {
    type State = readonly [ByteSize.ByteSize, Option.Option<ByteSize.ByteSize>];

    const chunk = toByteSize(chunkSize);

    const initial: State = [
      offset === undefined ? ByteSize.zero : toByteSize(offset),
      bytesToRead === undefined ? Option.none() : Option.some(toByteSize(bytesToRead)),
    ];

    return Stream.unfold(
      initial,
      ([position, remaining]): Effect.Effect<readonly [Uint8Array, State] | undefined, E, R> => {
        if (Option.isSome(remaining) && ByteSize.isZero(remaining.value)) {
          return Effect.undefined;
        }

        const size = Option.isSome(remaining) ? ByteSize.min(chunk, remaining.value) : chunk;

        return readAlloc(size, { position }).pipe(
          Effect.map((next) => {
            if (Option.isNone(next)) {
              return undefined;
            }

            const read = ByteSize.bytes(next.value.length);

            return [
              next.value,
              [
                ByteSize.sum(position, read),
                Option.map(remaining, (left) => ByteSize.subtractUnsafe(left, read)),
              ],
            ] as const;
          }),
        );
      },
    );
  };

  return { [BytesTypeId]: BytesTypeId, ...bytes, readAlloc, stream };
};

/**
 * Reads exactly the requested number of bytes from a {@link Bytes}.
 *
 * **When to use**
 *
 * Use when a fixed-size field must be read in full or rejected.
 *
 * **Gotchas**
 *
 * Returns `Option.none()` when the source ends before the requested size is
 * filled.
 *
 * **Example** (Reading a byte range)
 *
 * ```ts
 * import { Bytes } from "@trajs/bytes";
 * import { Effect, Option } from "effect";
 *
 * const source = Bytes.makeFromBuffer(Uint8Array.from([1, 2, 3, 4, 5]));
 * const read = await Effect.runPromise(Bytes.readExact(source, 2, { position: 1 }));
 *
 * Option.isSome(read) && Array.from(read.value) // => [2, 3]
 * ```
 *
 * @stability stable
 * @category getters
 */
export const readExact = <E, R>(
  source: Bytes<E, R>,
  size: ByteSize.Input,
  options?: ReadOptions,
): Effect.Effect<Option.Option<Uint8Array<ArrayBuffer>>, E, R> =>
  Effect.gen(function* () {
    const position =
      options?.position === undefined ? 0n : ByteSize.toBigInt(toByteSize(options.position));

    const buffer = new Uint8Array(ByteSize.toNumberUnsafe(toByteSize(size)));
    let offset = 0;

    while (offset < buffer.length) {
      const count = yield* source.read(buffer.subarray(offset), {
        position: position + BigInt(offset),
      });

      if (count === 0) return Option.none();
      offset += count;
    }

    return Option.some(buffer);
  });

/**
 * Creates a {@link Bytes} that reads from an existing buffer.
 *
 * **Gotchas**
 *
 * The length is captured at construction, and reads see later mutations of the
 * buffer.
 *
 * @stability stable
 * @category constructors
 */
export const makeFromBuffer = (buffer: Uint8Array<ArrayBufferLike>): Bytes =>
  make({
    length: Effect.succeed(ByteSize.bytes(buffer.length)),
    read: (target, options) => {
      const position =
        options?.position === undefined
          ? 0
          : toNumberOr(toByteSize(options.position), buffer.length);

      const size = Math.min(target.length, Math.max(0, buffer.length - position));
      const taken = buffer.subarray(position, position + size);

      target.set(taken);

      return Effect.succeed(taken.length);
    },
  });

/**
 * Creates a {@link Bytes} that reads from an existing `Uint8Array`.
 *
 * @stability stable
 * @category constructors
 */
export const makeFromUint8Array = (array: Uint8Array): Bytes => makeFromBuffer(array);

/**
 * Creates a {@link Bytes} backed by an open {@link FileSystem.File}.
 *
 * **Gotchas**
 *
 * The file handle must stay open while the source is read.
 *
 * @stability stable
 * @category constructors
 */
export const makeFromFile = (file: FileSystem.File): Bytes<PlatformError> =>
  make({
    length: file.stat.pipe(Effect.map((info) => info.size)),
    read: (buffer, options) =>
      file.read(buffer, {
        position:
          options?.position === undefined ? 0n : ByteSize.toBigInt(toByteSize(options.position)),
      }),
  });

/**
 * Joins several {@link Bytes} sources into one source.
 *
 * **Details**
 *
 * Positions and reads span the sources as one contiguous sequence.
 *
 * @stability stable
 * @category combining
 */
export const concat = <E, R>(chunks: ReadonlyArray<Bytes<E, R>>): Bytes<E, R> =>
  make({
    length: Effect.forEach(chunks, (chunk) => chunk.length).pipe(
      Effect.map((lengths) =>
        lengths.reduce((total, length) => ByteSize.sum(total, length), ByteSize.zero),
      ),
    ),
    read: (buffer, options) =>
      Effect.gen(function* () {
        let position =
          options?.position === undefined ? ByteSize.zero : toByteSize(options.position);

        let total = 0;

        for (const chunk of chunks) {
          if (total === buffer.length) {
            break;
          }

          const length = yield* chunk.length;

          if (position >= length) {
            position = ByteSize.subtractUnsafe(position, length);
            continue;
          }

          while (total < buffer.length && position < length) {
            const read = yield* chunk.read(buffer.subarray(total), { position });

            if (read === 0) {
              position = length;
              break;
            }

            total += read;
            position = ByteSize.sum(position, ByteSize.bytes(read));
          }

          if (total === buffer.length) {
            break;
          }

          position = ByteSize.subtractUnsafe(position, length);
        }

        return total;
      }),
  });
