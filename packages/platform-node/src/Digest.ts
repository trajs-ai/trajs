import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";

import * as Digest from "@trajs/utils/Digest";
import { Effect, Layer } from "effect";

const names = {
  MD5: "md5",
  "SHA-1": "sha1",
  "SHA-256": "sha256",
  "SHA-384": "sha384",
  "SHA-512": "sha512",
} as const;

const bytesOf = (value: number): Uint8Array => {
  const bytes = new Uint8Array(4);

  new DataView(bytes.buffer).setUint32(0, value);

  return bytes;
};

const hash = (name: string): Omit<Digest.Hasher, "algorithm"> => {
  const state = createHash(name);

  return {
    update: (chunk) => Effect.sync(() => void state.update(chunk)),
    digest: Effect.sync(() => new Uint8Array(state.digest())),
  };
};

const checksum = (): Omit<Digest.Hasher, "algorithm"> => {
  let value = 0;

  return {
    update: (chunk) =>
      Effect.sync(() => {
        value = crc32(chunk, value);
      }),
    digest: Effect.sync(() => bytesOf(value)),
  };
};

export const layer: Layer.Layer<Digest.Digest> = Digest.make((algorithm) =>
  Effect.sync(() => (algorithm.name === "CRC-32" ? checksum() : hash(names[algorithm.name]))),
);
