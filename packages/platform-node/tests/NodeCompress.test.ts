import {
  deflateRawSync,
  deflateSync,
  gunzipSync,
  gzipSync,
  inflateRawSync,
  inflateSync,
} from "node:zlib";

import * as Compress from "@trajs/utils/Compress";
import { Effect, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { layer } from "#/NodeCompress.ts";

const data = new TextEncoder().encode("a trajectory carried through a frame ".repeat(64));

const empty = new Uint8Array(0);

const parts = [data.subarray(0, 7), data.subarray(7, 700), data.subarray(700)];

const algorithms = [Compress.deflate, Compress.deflateRaw, Compress.gzip];

// What the runtime writes each algorithm with on its own, so a test checks
// both directions against it.
const natives = {
  deflate: { compress: deflateSync, decompress: inflateSync },
  "deflate-raw": { compress: deflateRawSync, decompress: inflateRawSync },
  gzip: { compress: gzipSync, decompress: gunzipSync },
} satisfies Record<
  Compress.Algorithm,
  {
    readonly compress: (data: Uint8Array) => Uint8Array;
    readonly decompress: (data: Uint8Array) => Uint8Array;
  }
>;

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

describe("Compress", () => {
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
            Effect.map((bytes) => Uint8Array.from(natives[algorithm].decompress(bytes))),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("reads a frame the runtime writes on its own", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) => Compress.decompress(algorithm)(natives[algorithm].compress(data)),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("writes a stream the runtime reads back as the bytes fed", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          streamed(algorithm, parts).pipe(
            Effect.map((bytes) => Uint8Array.from(natives[algorithm].decompress(bytes))),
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
              readStreamed(algorithm, [bytes.subarray(0, 40), bytes.subarray(40)]),
            ),
          ),
        { concurrency: 1 },
      ),
    );

    expect(reads).toEqual(algorithms.map(() => data));
  });

  it("reads back a compressed stream fed a chunk at a time", async () => {
    const reads = await run(
      Effect.forEach(
        algorithms,
        (algorithm) =>
          Compress.compress(algorithm)(data).pipe(
            Effect.flatMap((bytes) =>
              readStreamed(algorithm, [
                bytes.subarray(0, 3),
                bytes.subarray(3, 90),
                bytes.subarray(90),
              ]),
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

  it("stops a stream it no longer reads", async () => {
    const bytes = await run(
      Stream.fromIterable(parts).pipe(
        Compress.compressStream(Compress.gzip),
        Stream.take(1),
        Stream.runCollect,
        Effect.map(concat),
      ),
    );

    expect(bytes.length).toBeGreaterThan(0);
  });

  it("fails on bytes that are not a frame", async () => {
    const error = await run(
      Compress.decompress(Compress.gzip)(new TextEncoder().encode("not a frame")).pipe(Effect.flip),
    );

    expect(error).toBeInstanceOf(Compress.CompressError);
    expect(error.reason._tag).toBe("CompressFailed");
  });
});
