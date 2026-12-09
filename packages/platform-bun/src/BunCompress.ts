import * as Compress from "@trajs/utils/Compress";
import { Effect, Layer } from "effect";

// SAFETY: `CompressionStream` is a transform stream at runtime; `@types/node`
// declares its two sides with the equivalent `node:stream/web` streams.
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
