import { Context, Effect, Layer, Sink } from "effect";
import * as CryptoError from "effect/crypto/CryptoError";
import * as Hex from "effect/encoding/Hex";

export interface Algorithm {
  readonly name: "CRC-32" | "MD5" | "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

  readonly outputLength: number;
}

export const crc32: Algorithm = { name: "CRC-32", outputLength: 4 };

export const md5: Algorithm = { name: "MD5", outputLength: 16 };

export const sha1: Algorithm = { name: "SHA-1", outputLength: 20 };

export const sha256: Algorithm = { name: "SHA-256", outputLength: 32 };

export const sha384: Algorithm = { name: "SHA-384", outputLength: 48 };

export const sha512: Algorithm = { name: "SHA-512", outputLength: 64 };

export interface Hasher {
  readonly algorithm: Algorithm;

  readonly update: (chunk: Uint8Array) => Effect.Effect<void, CryptoError.CryptoError>;

  readonly digest: Effect.Effect<Uint8Array, CryptoError.CryptoError>;
}

const invalid = (description: string) =>
  new CryptoError.CryptoError({
    module: "Digest",
    method: "update",
    reason: new CryptoError.InvalidArgument({ description }),
  });

const unsupported = (algorithm: Algorithm) =>
  new CryptoError.CryptoError({
    module: "Digest",
    method: "hasher",
    reason: new CryptoError.Unsupported({
      description: `unsupported algorithm: ${algorithm.name}`,
    }),
  });

// A running digest is read once, and every later read answers the same bytes.
const makeHasher = (algorithm: Algorithm, state: Omit<Hasher, "algorithm">): Hasher => {
  let digest: Uint8Array | undefined;

  const finish = Effect.suspend(() => {
    if (digest === undefined) {
      return Effect.map(state.digest, (bytes) => {
        digest = bytes;

        return bytes;
      });
    }

    return Effect.succeed(digest);
  });

  return {
    algorithm,
    update: (chunk) =>
      Effect.suspend(() => {
        if (digest !== undefined) {
          return Effect.fail(invalid("the hasher already read its digest"));
        }

        return state.update(chunk);
      }),
    digest: finish,
  };
};

export class Digest extends Context.Service<
  Digest,
  {
    readonly digest: (
      algorithm: Algorithm,
      data: Uint8Array,
    ) => Effect.Effect<Uint8Array, CryptoError.CryptoError>;

    readonly digestHex: (
      algorithm: Algorithm,
      data: Uint8Array,
    ) => Effect.Effect<string, CryptoError.CryptoError>;

    readonly hasher: (algorithm: Algorithm) => Effect.Effect<Hasher, CryptoError.CryptoError>;
  }
>()("@trajs/utils/Digest") {}

// The hasher is fed every chunk, so reading it once the stream ends reads the
// digest of the whole stream.
export const sink = (
  algorithm: Algorithm,
): Sink.Sink<Uint8Array, Uint8Array, never, CryptoError.CryptoError, Digest> =>
  Digest.use((service) => service.hasher(algorithm)).pipe(
    Effect.map((hasher) =>
      Sink.reduceEffect(
        () => hasher,
        (state, chunk: Uint8Array) => Effect.as(state.update(chunk), state),
      ).pipe(Sink.mapEffect((state) => state.digest)),
    ),
    Sink.unwrap,
  );

// A platform states what its runtime runs each algorithm with, and answers
// `undefined` for the ones it does not run. The algorithm is the one asked
// for, so a state states none of its own.
export const make = (
  state: (algorithm: Algorithm) => Effect.Effect<Omit<Hasher, "algorithm"> | undefined>,
): Layer.Layer<Digest> => {
  const open = (algorithm: Algorithm): Effect.Effect<Hasher, CryptoError.CryptoError> =>
    Effect.suspend(() => state(algorithm)).pipe(
      Effect.flatMap((running) =>
        running === undefined
          ? Effect.fail(unsupported(algorithm))
          : Effect.succeed(makeHasher(algorithm, running)),
      ),
    );

  const digest = (algorithm: Algorithm, data: Uint8Array) =>
    open(algorithm).pipe(
      Effect.flatMap((hasher) => hasher.update(data).pipe(Effect.andThen(hasher.digest))),
    );

  return Layer.succeed(Digest)({
    digest,
    digestHex: (algorithm, data) => Effect.map(digest(algorithm, data), Hex.encode),
    hasher: open,
  });
};
