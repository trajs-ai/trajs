import { Effect, Stream } from "effect";
import * as CryptoError from "effect/crypto/CryptoError";
import { describe, expect, it } from "vite-plus/test";

import * as Digest from "#/Digest.ts";

const abc = new TextEncoder().encode("abc");

// Stands in for a runtime: it reads back the chunks it was fed, so a test sees
// what arrived.
const layer = Digest.make((algorithm) =>
  Effect.sync(() => {
    if (algorithm.name !== "SHA-256") {
      return undefined;
    }

    let fed: Array<Uint8Array> = [];

    return {
      update: (chunk: Uint8Array) => Effect.sync(() => void fed.push(chunk)),
      digest: Effect.sync(() => Uint8Array.from(fed.flatMap((chunk) => Array.from(chunk)))),
    };
  }),
);

const run = <A, E>(effect: Effect.Effect<A, E, Digest.Digest>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(layer)));

describe("Digest", () => {
  it("reads the digest of no bytes from an empty stream", async () => {
    const bytes = await run(Stream.empty.pipe(Stream.run(Digest.sink(Digest.sha256))));

    expect(bytes).toEqual(new Uint8Array(0));
  });

  it("feeds every chunk of a stream in order", async () => {
    const bytes = await run(
      Stream.make(abc.subarray(0, 1), abc.subarray(1, 2), abc.subarray(2)).pipe(
        Stream.run(Digest.sink(Digest.sha256)),
      ),
    );

    expect(bytes).toEqual(abc);
  });

  it("reads the same digest on every run", async () => {
    const [first, second] = await run(
      Effect.gen(function* () {
        const service = yield* Digest.Digest;
        const hasher = yield* service.hasher(Digest.sha256);

        yield* hasher.update(abc);

        return [yield* hasher.digest, yield* hasher.digest] as const;
      }),
    );

    expect(first).toEqual(second);
  });

  it("rejects a chunk fed after the digest was read", async () => {
    const error = await run(
      Effect.gen(function* () {
        const service = yield* Digest.Digest;
        const hasher = yield* service.hasher(Digest.sha256);

        yield* hasher.digest;

        return yield* hasher.update(abc);
      }).pipe(Effect.flip),
    );

    expect(CryptoError.isCryptoError(error)).toBe(true);
    expect(error.reason._tag).toBe("InvalidArgument");
  });

  it("rejects an algorithm the runtime does not run", async () => {
    const error = await run(
      Effect.gen(function* () {
        const service = yield* Digest.Digest;

        return yield* service.hasher(Digest.crc32);
      }).pipe(Effect.flip),
    );

    expect(CryptoError.isCryptoError(error)).toBe(true);
    expect(error.reason._tag).toBe("Unsupported");
  });

  it("reads a digest as lowercase hex", async () => {
    const hex = await run(Digest.Digest.use((service) => service.digestHex(Digest.sha256, abc)));

    expect(hex).toBe("616263");
  });

  it("states the algorithm it runs", async () => {
    const algorithm = await run(
      Digest.Digest.use((service) => service.hasher(Digest.sha256)).pipe(
        Effect.map((hasher) => hasher.algorithm),
      ),
    );

    expect(algorithm).toBe(Digest.sha256);
  });
});
