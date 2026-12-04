import { ByteSize, Data, Effect, Option, Predicate, Stream, SynchronizedRef } from "effect";

import type { Bytes } from "#/Bytes.ts";

export type SeekMode = "start" | "current";

export type SeekOffset = ByteSize.Input;

export interface StreamOptions {
  readonly bytesToRead?: ByteSize.Input;
  readonly chunkSize?: ByteSize.Input;
}

export class BytesCursorError extends Data.TaggedError("BytesCursorError")<{
  readonly reason: "beforeStart";
  readonly from: SeekMode;
  readonly offset: bigint;
  readonly position: ByteSize.ByteSize;
}> {
  override get message(): string {
    return `Cannot seek by ${this.offset} bytes from ${
      this.from === "start" ? "the start" : "the current position"
    } of ${this.position}: the resulting position is negative`;
  }
}

export interface BytesCursor<out E = never, out R = never> {
  readonly position: Effect.Effect<ByteSize.ByteSize>;

  readonly length: Effect.Effect<ByteSize.ByteSize, E, R>;

  readonly remaining: Effect.Effect<ByteSize.ByteSize, E, R>;

  readonly seek: (
    offset: SeekOffset,
    from?: SeekMode,
  ) => Effect.Effect<ByteSize.ByteSize, BytesCursorError>;

  readonly read: (buffer: Uint8Array) => Effect.Effect<number, E, R>;

  readonly readAlloc: (size: ByteSize.Input) => Effect.Effect<Option.Option<Uint8Array>, E, R>;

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

export const make = <E = never, R = never>(bytes: Bytes<E, R>): Effect.Effect<BytesCursor<E, R>> =>
  Effect.map(SynchronizedRef.make(ByteSize.zero), (ref) => {
    const position = SynchronizedRef.get(ref);
    const length = bytes.length;

    const remaining = Effect.flatMap(position, (current) =>
      Effect.map(length, (total) =>
        Option.getOrElse(ByteSize.subtract(total, current), () => ByteSize.zero),
      ),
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
            return Effect.succeed(undefined);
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
