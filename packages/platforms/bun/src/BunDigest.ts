import { Digest } from "@trajs/utils";
import { Effect, Layer } from "effect";

const names = {
  MD5: "md5",
  "SHA-1": "sha1",
  "SHA-256": "sha256",
  "SHA-384": "sha384",
  "SHA-512": "sha512",
} as const;

const hash = (name: (typeof names)[keyof typeof names]): Omit<Digest.Hasher, "algorithm"> => {
  const state = new Bun.CryptoHasher(name);

  return {
    update: (chunk) => Effect.sync(() => void state.update(chunk)),
    digest: Effect.sync(() => new Uint8Array(state.digest())),
  };
};

export const layer: Layer.Layer<Digest.Digest> = Digest.make((algorithm) =>
  Effect.sync(() => hash(names[algorithm.name])),
);
