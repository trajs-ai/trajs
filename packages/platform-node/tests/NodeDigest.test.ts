import * as Digest from "@trajs/utils/Digest";
import { Effect, Stream } from "effect";
import * as Hex from "effect/encoding/Hex";
import { describe, expect, it } from "vite-plus/test";

import { layer } from "#/NodeDigest.ts";

const abc = new TextEncoder().encode("abc");

const chunks = [abc.subarray(0, 1), abc.subarray(1)];

const algorithms = [
  Digest.crc32,
  Digest.md5,
  Digest.sha1,
  Digest.sha256,
  Digest.sha384,
  Digest.sha512,
];

const vectors = {
  [Digest.crc32.name]: "352441c2",
  [Digest.md5.name]: "900150983cd24fb0d6963f7d28e17f72",
  [Digest.sha1.name]: "a9993e364706816aba3e25717850c26c9cd0d89d",
  [Digest.sha256.name]: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  [Digest.sha384.name]:
    "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7",
  [Digest.sha512.name]:
    "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
};

const empty = [
  "00000000",
  "d41d8cd98f00b204e9800998ecf8427e",
  "da39a3ee5e6b4b0d3255bfef95601890afd80709",
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "38b060a751ac96384cd9327eb1b1e36a21fdb71114be07434c0cc7bf63f6e1da274edebfe76f65fbd51ad2f14898b95b",
  "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e",
];

const run = <A, E>(effect: Effect.Effect<A, E, Digest.Digest>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(layer)));

const streamed = (algorithm: Digest.Algorithm, fed: Array<Uint8Array>) =>
  Stream.fromIterable(fed).pipe(Stream.run(Digest.sink(algorithm)), Effect.map(Hex.encode));

describe("Digest", () => {
  it("reads the vector of every algorithm", async () => {
    const reads = await run(
      Effect.gen(function* () {
        const service = yield* Digest.Digest;

        return {
          [Digest.crc32.name]: yield* service.digestHex(Digest.crc32, abc),
          [Digest.md5.name]: yield* service.digestHex(Digest.md5, abc),
          [Digest.sha1.name]: yield* service.digestHex(Digest.sha1, abc),
          [Digest.sha256.name]: yield* service.digestHex(Digest.sha256, abc),
          [Digest.sha384.name]: yield* service.digestHex(Digest.sha384, abc),
          [Digest.sha512.name]: yield* service.digestHex(Digest.sha512, abc),
        };
      }),
    );

    expect(reads).toEqual(vectors);
  });

  it("reads the same digest of a stream fed a chunk at a time", async () => {
    const reads = await run(
      Effect.forEach(algorithms, (algorithm) => streamed(algorithm, chunks), { concurrency: 1 }),
    );

    expect(reads).toEqual(algorithms.map((algorithm) => vectors[algorithm.name]));
  });

  it("reads the digest of no bytes from an empty stream", async () => {
    const reads = await run(
      Effect.forEach(algorithms, (algorithm) => streamed(algorithm, []), { concurrency: 1 }),
    );

    expect(reads).toEqual(empty);
  });
});
