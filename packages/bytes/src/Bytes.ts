import { ByteSize, Effect, FileSystem, Option, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

export const BytesTypeId = "~trajs/bytes/Bytes";

export interface ReadOptions {
  readonly position?: ByteSize.Input;
}

export interface StreamOptions {
  readonly offset?: ByteSize.Input;
  readonly bytesToRead?: ByteSize.Input;
  readonly chunkSize?: ByteSize.Input;
}

export interface Bytes<out E = never, out R = never> {
  readonly [BytesTypeId]: typeof BytesTypeId;

  readonly length: Effect.Effect<ByteSize.ByteSize, E, R>;

  readonly read: (buffer: Uint8Array, options?: ReadOptions) => Effect.Effect<number, E, R>;

  readonly readAlloc: (
    size: ByteSize.Input,
    options?: ReadOptions,
  ) => Effect.Effect<Option.Option<Uint8Array>, E, R>;

  readonly stream: (options?: StreamOptions) => Stream.Stream<Uint8Array, E, R>;
}

export type BytesSink<E = never, R = never> = Sink.Sink<Bytes<E, R>, Uint8Array, Uint8Array, E, R>;

const defaultChunkSize = ByteSize.kibibytes(64);

const toByteSize = (input: ByteSize.Input): ByteSize.ByteSize => ByteSize.fromInputUnsafe(input);

const toNumberOr = (size: ByteSize.ByteSize, fallback: number): number =>
  Option.getOrElse(ByteSize.toNumber(size), () => fallback);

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

export const readExactly = <E, R>(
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

export const makeFromUint8Array = (array: Uint8Array): Bytes => makeFromBuffer(array);

export const makeFromFile = (file: FileSystem.File): Bytes<PlatformError> =>
  make({
    length: file.stat.pipe(Effect.map((info) => info.size)),
    read: (buffer, options) =>
      file.read(buffer, {
        position:
          options?.position === undefined ? 0n : ByteSize.toBigInt(toByteSize(options.position)),
      }),
  });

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
              // The chunk ended before its declared length, so there is nothing
              // more to read from it.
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
