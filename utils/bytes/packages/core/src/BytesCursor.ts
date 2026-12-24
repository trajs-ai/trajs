/**
 * Sequential reading of a {@link Bytes} through a movable position.
 *
 * {@link make} wraps a {@link Bytes} as a {@link BytesCursor}, which advances
 * the position on each read and moves it on `seek`.
 *
 * @stability stable
 */
import { ByteSize, Data, Effect, Option, Predicate, Stream, SynchronizedRef } from "effect";

import type { Bytes } from "#/Bytes.ts";

/**
 * Reference point a seek offset is measured from.
 *
 * @stability stable
 * @category models
 */
export type SeekMode = "start" | "current";

/**
 * Signed number of bytes a seek moves by.
 *
 * @stability stable
 * @category models
 */
export type SeekOffset = ByteSize.Input;

/**
 * Options for streaming a {@link BytesCursor} from the current position.
 *
 * @stability stable
 * @category models
 */
export interface StreamOptions {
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
 * Error raised when a seek would place a {@link BytesCursor} before the start of
 * the source.
 *
 * @stability stable
 * @category errors
 */
export class BytesCursorError extends Data.TaggedError("BytesCursorError")<{
  readonly reason: "beforeStart";
  readonly from: SeekMode;
  /**
   * Byte distance the failed seek applied.
   */
  readonly offset: bigint;
  /**
   * Position the cursor held when the seek failed.
   */
  readonly position: ByteSize.ByteSize;
}> {
  override get message(): string {
    return `Cannot seek by ${this.offset} bytes from ${
      this.from === "start" ? "the start" : "the current position"
    } of ${this.position}: the resulting position is negative`;
  }
}

/**
 * Positioned reader over a {@link Bytes}.
 *
 * @stability stable
 * @category models
 */
export interface BytesCursor<out E = never, out R = never> {
  /**
   * Current byte offset, starting at zero.
   */
  readonly position: Effect.Effect<ByteSize.ByteSize>;

  /**
   * Total number of bytes in the underlying {@link Bytes}.
   */
  readonly length: Effect.Effect<ByteSize.ByteSize, E, R>;

  /**
   * Bytes between `position` and the end, or `0` when positioned past the end.
   */
  readonly remaining: Effect.Effect<ByteSize.ByteSize, E, R>;

  /**
   * Moves the cursor and returns the new position.
   *
   * **Gotchas**
   *
   * `from` defaults to `"start"`. A move before the start fails and leaves the
   * position unchanged, while moves past the end are allowed.
   */
  readonly seek: (
    offset: SeekOffset,
    from?: SeekMode,
  ) => Effect.Effect<ByteSize.ByteSize, BytesCursorError>;

  /**
   * Fills `buffer` from the current position, advances by the byte count, and
   * returns that count, or `0` at the end of the source.
   */
  readonly read: (buffer: Uint8Array) => Effect.Effect<number, E, R>;

  /**
   * Allocates up to `size` bytes at the current position and advances by the
   * bytes returned, or `Option.none()` at the end of the source.
   */
  readonly readAlloc: (size: ByteSize.Input) => Effect.Effect<Option.Option<Uint8Array>, E, R>;

  /**
   * Emits bytes in chunks and advances the position by the bytes emitted.
   */
  readonly stream: (options?: StreamOptions) => Stream.Stream<Uint8Array, E, R>;
}

const defaultChunkSize = ByteSize.kibibytes(64);

const toOffset = (offset: SeekOffset): bigint => {
  if (Predicate.isBigInt(offset)) {
    return offset;
  }

  if (Predicate.isNumber(offset)) {
    if (!Number.isSafeInteger(offset)) {
      throw new Error(`Invalid seek offset: expected a safe integer, received ${offset}`);
    }

    return BigInt(offset);
  }

  const negative = offset.startsWith("-");
  const magnitude = ByteSize.fromStringUnsafe(negative ? offset.slice(1) : offset);
  const value = ByteSize.toBigInt(magnitude);

  return negative ? -value : value;
};

const advance = (position: ByteSize.ByteSize, count: number): ByteSize.ByteSize =>
  ByteSize.sum(position, ByteSize.bytes(count));

/**
 * Creates a {@link BytesCursor} starting at the beginning of a {@link Bytes}.
 *
 * **Details**
 *
 * Concurrent operations on one cursor are serialized.
 *
 * **Example** (Reading and seeking)
 *
 * ```ts
 * import { Bytes, BytesCursor } from "@trajs/bytes";
 * import { Effect, Option } from "effect";
 *
 * const cursor = await Effect.runPromise(
 *   BytesCursor.make(Bytes.makeFromBuffer(Uint8Array.from([1, 2, 3, 4, 5]))),
 * );
 *
 * const first = await Effect.runPromise(cursor.readAlloc(2));
 * Option.isSome(first) && Array.from(first.value) // => [1, 2]
 *
 * await Effect.runPromise(cursor.seek(1, "current"));
 * const next = await Effect.runPromise(cursor.readAlloc(2));
 * Option.isSome(next) && Array.from(next.value) // => [4, 5]
 * ```
 *
 * @stability stable
 * @category constructors
 */
export const make = <E = never, R = never>(bytes: Bytes<E, R>): Effect.Effect<BytesCursor<E, R>> =>
  Effect.map(SynchronizedRef.make(ByteSize.zero), (ref) => {
    const position = SynchronizedRef.get(ref);
    const length = bytes.length;

    const remaining = Effect.zipWith(position, length, (current, total) =>
      Option.getOrElse(ByteSize.subtract(total, current), () => ByteSize.zero),
    );

    const seek: BytesCursor<E, R>["seek"] = (offset, from = "start") =>
      SynchronizedRef.modifyEffect(ref, (current) => {
        const delta = toOffset(offset);
        const base = from === "start" ? 0n : ByteSize.toBigInt(current);
        const next = base + delta;

        if (next < 0n) {
          return Effect.fail(
            new BytesCursorError({
              reason: "beforeStart",
              from,
              offset: delta,
              position: current,
            }),
          );
        }

        const nextPosition = ByteSize.bytes(next);

        return Effect.succeed([nextPosition, nextPosition] as const);
      });

    const read: BytesCursor<E, R>["read"] = (buffer) =>
      SynchronizedRef.modifyEffect(ref, (current) =>
        bytes
          .read(buffer, { position: current })
          .pipe(Effect.map((count) => [count, advance(current, count)] as const)),
      );

    const readAlloc: BytesCursor<E, R>["readAlloc"] = (size) =>
      Effect.suspend(() => {
        const requested = ByteSize.fromInputUnsafe(size);

        return SynchronizedRef.modifyEffect(ref, (current) =>
          bytes
            .readAlloc(requested, { position: current })
            .pipe(
              Effect.map((next): readonly [Option.Option<Uint8Array>, ByteSize.ByteSize] =>
                Option.isNone(next) ? [next, current] : [next, advance(current, next.value.length)],
              ),
            ),
        );
      });

    const stream = ({
      bytesToRead,
      chunkSize = defaultChunkSize,
    }: StreamOptions = {}): Stream.Stream<Uint8Array, E, R> => {
      const chunk = ByteSize.fromInputUnsafe(chunkSize);

      const initial =
        bytesToRead === undefined
          ? Option.none<ByteSize.ByteSize>()
          : Option.some(ByteSize.fromInputUnsafe(bytesToRead));

      return Stream.unfold(
        initial,
        (
          remaining,
        ): Effect.Effect<
          readonly [Uint8Array, Option.Option<ByteSize.ByteSize>] | undefined,
          E,
          R
        > => {
          if (Option.isSome(remaining) && ByteSize.isZero(remaining.value)) {
            return Effect.undefined;
          }

          const size = Option.isSome(remaining) ? ByteSize.min(chunk, remaining.value) : chunk;

          return readAlloc(size).pipe(
            Effect.map((next) => {
              if (Option.isNone(next)) {
                return undefined;
              }

              const taken = ByteSize.bytes(next.value.length);

              return [
                next.value,
                Option.map(remaining, (left) => ByteSize.subtractUnsafe(left, taken)),
              ] as const;
            }),
          );
        },
      );
    };

    return { position, length, remaining, seek, read, readAlloc, stream };
  });
