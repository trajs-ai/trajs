import * as legacy from "@noble/hashes/legacy.js";
import * as sha2 from "@noble/hashes/sha2.js";
import * as Digest from "@trajs/utils/Digest";
import { Effect, Layer } from "effect";

interface State {
  update(chunk: Uint8Array): void;

  digest(): Uint8Array;
}

const states = {
  MD5: legacy.md5,
  "SHA-1": legacy.sha1,
  "SHA-256": sha2.sha256,
  "SHA-384": sha2.sha384,
  "SHA-512": sha2.sha512,
} satisfies Record<Exclude<Digest.Algorithm["name"], "CRC-32">, { create(): State }>;

const table = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit++) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }

  return value;
});

const bytesOf = (value: number): Uint8Array => {
  const bytes = new Uint8Array(4);

  new DataView(bytes.buffer).setUint32(0, value);

  return bytes;
};

const hash = (
  name: Exclude<Digest.Algorithm["name"], "CRC-32">,
): Omit<Digest.Hasher, "algorithm"> => {
  const state = states[name].create();

  return {
    update: (chunk) => Effect.sync(() => void state.update(chunk)),
    digest: Effect.sync(() => state.digest()),
  };
};

// CRC-32 with the polynomial of zlib and PNG, for the runtime that states no
// checksum of its own.
const checksum = (): Omit<Digest.Hasher, "algorithm"> => {
  let value = 0;

  return {
    update: (chunk) =>
      Effect.sync(() => {
        let crc = ~value;

        for (const byte of chunk) {
          crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        }

        value = ~crc >>> 0;
      }),
    digest: Effect.sync(() => bytesOf(value)),
  };
};

export const layer: Layer.Layer<Digest.Digest> = Digest.make((algorithm) =>
  Effect.sync(() => (algorithm.name === "CRC-32" ? checksum() : hash(algorithm.name))),
);
