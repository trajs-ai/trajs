import { Bytes, Effect, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Compress from "#/Compress.ts";

const abc = new TextEncoder().encode("abc");

const text = new TextDecoder();

// Stands in for a runtime: it passes each fed chunk back out, and ends with
// every byte fed, reversed when compressing, so a test sees the order and the
// direction.
const layer = Compress.make((algorithm, direction) =>
  Effect.sync(() => {
    if (algorithm !== Compress.gzip) {
      return undefined;
    }

    const fed: Array<Uint8Array> = [];

    return new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        if (chunk[0] === 0x21) {
          controller.error(new Error("a byte it cannot carry"));

          return;
        }

        fed.push(chunk);
        controller.enqueue(chunk);
      },
      flush: (controller) => {
        const bytes = Uint8Array.from(fed.flatMap((chunk) => Array.from(chunk)));

        controller.enqueue(direction === "compress" ? bytes.reverse() : bytes);
      },
    });
  }),
);

const run = <A, E>(effect: Effect.Effect<A, E, Compress.Compress>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(layer)));

const parts = [abc.subarray(0, 1), abc.subarray(1, 2), abc.subarray(2)];

describe("Compress", () => {
  it("compresses the bytes it is handed in one pass", async () => {
    const bytes = await run(Compress.compress(Compress.gzip)(abc));

    expect(text.decode(bytes)).toBe("abccba");
  });

  it("decompresses the bytes it is handed in one pass", async () => {
    const bytes = await run(Compress.decompress(Compress.gzip)(abc));

    expect(text.decode(bytes)).toBe("abcabc");
  });

  it("compresses a stream to the bytes of one pass", async () => {
    const bytes = await run(
      Stream.fromIterable(parts).pipe(
        Compress.compressStream(Compress.gzip),
        Stream.runCollect,
        Effect.map(Bytes.concat),
      ),
    );

    expect(text.decode(bytes)).toBe("abccba");
  });

  it("emits the chunks a codec produces as the stream runs", async () => {
    const chunks = await run(
      Stream.fromIterable(parts).pipe(Compress.compressStream(Compress.gzip), Stream.runCollect),
    );

    expect(chunks.map((chunk) => text.decode(chunk))).toEqual(["a", "b", "c", "cba"]);
  });

  it("compresses no bytes from an empty stream", async () => {
    const bytes = await run(
      Stream.empty.pipe(
        Compress.compressStream(Compress.gzip),
        Stream.runCollect,
        Effect.map(Bytes.concat),
      ),
    );

    expect(bytes).toEqual(new Uint8Array(0));
  });

  it("rejects an algorithm the runtime does not run", async () => {
    const error = await run(Compress.compress(Compress.deflate)(abc).pipe(Effect.flip));

    expect(error).toBeInstanceOf(Compress.CompressError);
    expect(error.reason._tag).toBe("CompressUnsupported");
    expect(error.message).toBe("unsupported algorithm: deflate (compress)");
  });

  it("reports a codec that fails", async () => {
    const error = await run(
      Compress.compress(Compress.gzip)(new TextEncoder().encode("!!")).pipe(Effect.flip),
    );

    expect(error).toBeInstanceOf(Compress.CompressError);
    expect(error.reason._tag).toBe("CompressFailed");
    expect(error.message).toBe("compress failed: a byte it cannot carry");
  });
});
