import * as legacy from "@noble/hashes/legacy.js";
import * as sha2 from "@noble/hashes/sha2.js";
import { Digest } from "@trajs/utils";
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
} satisfies Record<Digest.Algorithm["name"], { create(): State }>;

const hash = (name: Digest.Algorithm["name"]): Omit<Digest.Hasher, "algorithm"> => {
  const state = states[name].create();

  return {
    update: (chunk) => Effect.sync(() => void state.update(chunk)),
    digest: Effect.sync(() => state.digest()),
  };
};

export const layer: Layer.Layer<Digest.Digest> = Digest.make((algorithm) =>
  Effect.sync(() => hash(algorithm.name)),
);
