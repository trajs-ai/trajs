import type { Duplex } from "node:stream";
import { Readable, Writable } from "node:stream";
import {
  createDeflate,
  createDeflateRaw,
  createGunzip,
  createGzip,
  createInflate,
  createInflateRaw,
} from "node:zlib";

import * as Compress from "@trajs/utils/Compress";
import { Effect, Layer } from "effect";

const codecs = {
  deflate: { compress: createDeflate, decompress: createInflate },
  "deflate-raw": { compress: createDeflateRaw, decompress: createInflateRaw },
  gzip: { compress: createGzip, decompress: createGunzip },
} satisfies Record<Compress.Algorithm, Record<Compress.Direction, () => Duplex>>;

// zlib runs a frame as a duplex stream. The web streams a codec is stated as
// are the two halves of that stream.
const web = (stream: Duplex): TransformStream<Uint8Array, Uint8Array> => ({
  readable: Readable.toWeb(stream),
  writable: Writable.toWeb(stream),
});

export const layer: Layer.Layer<Compress.Compress> = Compress.make((algorithm, direction) =>
  Effect.sync(() => web(codecs[algorithm][direction]())),
);
