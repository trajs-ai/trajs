import { Compress } from "@trajs/utils";
import { Effect, Layer } from "effect";

// SAFETY: the browser's `CompressionStream` is a `TransformStream`.
const codec = (stream: CompressionStream | DecompressionStream) =>
  stream as TransformStream<Uint8Array, Uint8Array>;

export const layer: Layer.Layer<Compress.Compress> = Compress.make((algorithm, direction) =>
  Effect.sync(() =>
    codec(
      direction === "compress"
        ? new CompressionStream(algorithm)
        : new DecompressionStream(algorithm),
    ),
  ),
);
