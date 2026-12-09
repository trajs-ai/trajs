import { gunzipSync, inflateRawSync, inflateSync } from "node:zlib";

import * as Compress from "@trajs/utils/Compress";
import { Effect, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { layer } from "#/BrowserCompress.ts";

const data = new TextEncoder().encode("a trajectory carried through a frame ".repeat(64));

const empty = new Uint8Array(0);

const parts = [data.subarray(0, 7), data.subarray(7, 700), data.subarray(700)];

const algorithms = [Compress.deflate, Compress.deflateRaw, Compress.gzip];

// What `node:zlib` reads each algorithm with on its own, so a test checks a
// frame this layer wrote against it.
const natives = {
  deflate: inflateSync,
  "deflate-raw": inflateRawSync,
  gzip: gunzipSync,
} satisfies Record<Compress.Algorithm, (bytes: Uint8Array) => Uint8Array>;

const run = <A, E>(effect: Effect.Effect<A, E, Compress.Compress>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(layer)));

const concat = (chunks: ReadonlyArray<Uint8Array>): Uint8Array =>
  Uint8Array.from(Buffer.concat(chunks));

const streamed = (algorithm: Compress.Algorithm, chunks: ReadonlyArray<Uint8Array>) =>
  Stream.fromIterable(chunks).pipe(
    Compress.compressStream(algorithm),
    Stream.runCollect,
    Effect.map(concat),
  );

const readStreamed = (algorithm: Compress.Algorithm, chunks: ReadonlyArray<Uint8Array>) =>
  Stream.fromIterable(chunks).pipe(
    Compress.decompressStream(algorithm),
    Stream.runCollect,
    Effect.map(concat),
  );

describe("BrowserCompress", () => {
  it("reads back the bytes every algorithm compressed", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          Compress.compress(algorithm)(data).pipe(
            Effect.flatMap((bytes) => Compress.decompress(algorithm)(bytes)),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("writes a frame the runtime reads on its own", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          Compress.compress(algorithm)(data).pipe(
            Effect.map((bytes) => Uint8Array.from(natives[algorithm](bytes))),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("reads back the stream it compressed", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          streamed(algorithm, parts).pipe(
            Effect.flatMap((bytes) =>
              readStreamed(algorithm, [bytes.subarray(0, 3), bytes.subarray(3)]),
            ),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("compresses no bytes and reads them back", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          Compress.compress(algorithm)(empty).pipe(
            Effect.flatMap((bytes) => Compress.decompress(algorithm)(bytes)),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => empty));
  });

  it("fails on bytes that are not a frame", async () => {
    const error = await run(
      Compress.decompress(Compress.gzip)(new TextEncoder().encode("not a frame")).pipe(Effect.flip),
    );

    expect(error).toBeInstanceOf(Compress.CompressError);
    expect(error.reason._tag).toBe("CompressFailed");
  });
});
