import { ByteSize, Effect, FileSystem, Option, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

export { concat, Equivalence, Order } from "effect/Bytes";

export interface ReadOptions {
  readonly offset?: bigint;
  readonly size?: number;
}

export interface StreamOptions {
  readonly chunkSize?: number;
}

export interface Bytes<out E = never, out R = never> {
  readonly length: Effect.Effect<bigint, E, R>;

  readonly read: (buffer: Uint8Array, options?: ReadOptions) => Effect.Effect<number, E, R>;

  readonly readAlloc: (options?: ReadOptions) => Effect.Effect<Option.Option<Uint8Array>, E, R>;

  readonly stream: (options?: StreamOptions) => Stream.Stream<Uint8Array, E, R>;
}

export type BytesSink<E = never, R = never> = Sink.Sink<Bytes<E, R>, Uint8Array, Uint8Array, E, R>;

const defaultChunkSize = 64 * 1024;

export const make = <E = never, R = never>(bytes: {
  readonly length: Effect.Effect<bigint, E, R>;
  readonly read: (buffer: Uint8Array, options?: ReadOptions) => Effect.Effect<number, E, R>;
}): Bytes<E, R> => {
  const readAlloc = (options?: ReadOptions): Effect.Effect<Option.Option<Uint8Array>, E, R> => {
    const offset = options?.offset ?? 0n;
    const size = options?.size;

    const allocated =
      size === undefined
        ? // Everything left from the offset, which is nothing where the offset is
          // at or past the end of the sequence.
          bytes.length.pipe(
            Effect.map((length) => new Uint8Array(Number(length > offset ? length - offset : 0n))),
          )
        : Effect.sync(() => new Uint8Array(size));

    return allocated.pipe(
      Effect.flatMap((buffer) =>
        bytes.read(buffer, { offset, size: buffer.length }).pipe(
          // A read that takes nothing has reached the end of the sequence, which is none.
          Effect.map((read) =>
            read === 0
              ? Option.none()
              : Option.some(read === buffer.length ? buffer : buffer.subarray(0, read)),
          ),
        ),
      ),
    );
  };

  const stream = ({ chunkSize }: StreamOptions = { chunkSize: defaultChunkSize }) =>
    Stream.unfold(0n, (offset) =>
      readAlloc({ offset, size: chunkSize }).pipe(
        Effect.map((chunk) =>
          Option.match(chunk, {
            // The read before it ended there, and this one begins at the end it left.
            onNone: () => undefined,
            onSome: (held) => [held, offset + BigInt(held.length)] as const,
          }),
        ),
      ),
    );

  return { ...bytes, readAlloc, stream };
};

export const makeFromBuffer = (buffer: Uint8Array<ArrayBufferLike>): Bytes =>
  make({
    length: Effect.succeed(BigInt(buffer.length)),
    read: (held, options) => {
      const offset = Number(options?.offset ?? 0n);
      const size = Math.min(options?.size ?? held.length, held.length);
      const taken = buffer.subarray(offset, offset + size);

      held.set(taken);

      return Effect.succeed(taken.length);
    },
  });

export const makeFromFile = (file: FileSystem.File): Bytes<PlatformError> =>
  make({
    length: file.stat.pipe(Effect.map((info) => ByteSize.toBigInt(info.size))),
    read: (buffer, options) =>
      file.read(buffer.subarray(0, options?.size ?? buffer.length), {
        position: options?.offset ?? 0n,
      }),
  });
