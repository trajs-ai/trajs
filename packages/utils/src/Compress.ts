import { Bytes, Channel, Context, Data, Effect, Layer, Stream } from "effect";

// The algorithm names are the ones a browser and `node:zlib` state them with.
export type Algorithm = "deflate" | "deflate-raw" | "gzip";

export const deflate: Algorithm = "deflate";

export const deflateRaw: Algorithm = "deflate-raw";

export const gzip: Algorithm = "gzip";

// A body kept as it is.
export const none = "none";

export type Codec = Algorithm | typeof none;

export type Direction = "compress" | "decompress";

export class CompressUnsupported extends Data.TaggedError("CompressUnsupported")<{
  readonly algorithm: Algorithm;
  readonly direction: Direction;
}> {
  override get message(): string {
    return `unsupported algorithm: ${this.algorithm} (${this.direction})`;
  }
}

export class CompressFailed extends Data.TaggedError("CompressFailed")<{
  readonly direction: Direction;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `${this.direction} failed: ${this.cause instanceof Error ? this.cause.message : String(this.cause)}`;
  }
}

export type CompressErrorReason = CompressUnsupported | CompressFailed;

export class CompressError extends Data.TaggedError("CompressError")<{
  readonly reason: CompressErrorReason;
}> {
  static readonly unsupported = (algorithm: Algorithm, direction: Direction) =>
    new CompressError({ reason: new CompressUnsupported({ algorithm, direction }) });

  static readonly failed = (direction: Direction, cause: unknown) =>
    new CompressError({ reason: new CompressFailed({ direction, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

export class Compress extends Context.Service<
  Compress,
  {
    readonly compressor: (
      algorithm: Algorithm,
    ) => Effect.Effect<TransformStream<Uint8Array, Uint8Array>, CompressError>;

    readonly decompressor: (
      algorithm: Algorithm,
    ) => Effect.Effect<TransformStream<Uint8Array, Uint8Array>, CompressError>;
  }
>()("@trajs/utils/Compress") {}

const open = (direction: Direction) => (algorithm: Algorithm) =>
  Compress.use((service) =>
    direction === "compress" ? service.compressor(algorithm) : service.decompressor(algorithm),
  );

// The codec is written a chunk at a time and read as it produces, so a stream
// is compressed without being collected first.
const channel = <E>(direction: Direction, algorithm: Algorithm) =>
  open(direction)(algorithm).pipe(
    Effect.map((codec) =>
      Channel.fromTransformStream<E, Uint8Array, Uint8Array, CompressError>({
        evaluate: () => codec,
        onError: (cause) => CompressError.failed(direction, cause),
      }),
    ),
    Channel.unwrap,
  );

// A codec of `none` is resolved here, so a platform states one codec per
// algorithm and nothing else.
const stream =
  (direction: Direction, codec: Codec) =>
  <E, R>(
    self: Stream.Stream<Uint8Array, E, R>,
  ): Stream.Stream<Uint8Array, E | CompressError, R | Compress> =>
    codec === none
      ? self
      : self.pipe(Stream.pipeThroughChannelOrFail(channel<E>(direction, codec)));

export const compressStream =
  (codec: Codec) =>
  <E, R>(
    self: Stream.Stream<Uint8Array, E, R>,
  ): Stream.Stream<Uint8Array, E | CompressError, R | Compress> =>
    stream("compress", codec)(self);

export const decompressStream =
  (codec: Codec) =>
  <E, R>(
    self: Stream.Stream<Uint8Array, E, R>,
  ): Stream.Stream<Uint8Array, E | CompressError, R | Compress> =>
    stream("decompress", codec)(self);

const once =
  (direction: Direction) =>
  (codec: Codec) =>
  (data: Uint8Array): Effect.Effect<Uint8Array, CompressError, Compress> =>
    codec === none
      ? Effect.succeed(data)
      : Stream.make(data).pipe(
          stream(direction, codec),
          Stream.runCollect,
          Effect.map(Bytes.concat),
        );

// A direct read writes its bytes as one chunk of the same codec a stream writes.
export const compress = once("compress");

export const decompress = once("decompress");

// A platform states what its runtime runs each algorithm with, in a direction.
// It answers `undefined` for the ones it does not run. The algorithm and the
// direction are the ones asked for, so a codec states none of its own.
export const make = (
  state: (
    algorithm: Algorithm,
    direction: Direction,
  ) => Effect.Effect<TransformStream<Uint8Array, Uint8Array> | undefined>,
): Layer.Layer<Compress> => {
  const codec =
    (direction: Direction) =>
    (algorithm: Algorithm): Effect.Effect<TransformStream<Uint8Array, Uint8Array>, CompressError> =>
      Effect.suspend(() => state(algorithm, direction)).pipe(
        Effect.filterOrFail(
          (running): running is TransformStream<Uint8Array, Uint8Array> => running !== undefined,
          () => CompressError.unsupported(algorithm, direction),
        ),
      );

  return Layer.succeed(Compress)({
    compressor: codec("compress"),
    decompressor: codec("decompress"),
  });
};
