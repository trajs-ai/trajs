import { type Bytes, BytesStore } from "@trajs/bytes";
import { Compress, Digest } from "@trajs/utils";
import {
  Bytes as ByteArray,
  Context,
  Data,
  Effect,
  Formatter,
  Layer,
  Schema,
  Sink,
  Stream,
} from "effect";

import * as Exchange from "#/Exchange.ts";
import * as Extkits from "#/Extkits.ts";
import * as Trajectory from "#/Trajectory.ts";

export type TrajectoryStoreDecoded<Extkits extends Extkits.Any> = Exchange.Decoded<
  Extkits,
  TrajectoryStoreError,
  Extkits.DecodingServices<Extkits>
>;

export interface TrajectoryStore {
  get: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (key: string) => Effect.Effect<TrajectoryStoreDecoded<Extkits>, TrajectoryStoreError>;

  set: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => <E, R>(
    key: string,
    trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
  ) => Effect.Effect<
    TrajectoryStoreDecoded<Extkits>,
    TrajectoryStoreError,
    R | Extkits.EncodingServices<Extkits>
  >;

  write: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    Sink.Sink<
      TrajectoryStoreDecoded<Extkits>,
      Trajectory.TrajectoryPart<Extkits>,
      never,
      TrajectoryStoreError,
      Extkits.EncodingServices<Extkits>
    >,
    TrajectoryStoreError
  >;

  remove: (key: string) => Effect.Effect<void, TrajectoryStoreError>;

  clear: Effect.Effect<void, TrajectoryStoreError>;

  clearPrefix: (prefix: string) => Effect.Effect<void, TrajectoryStoreError>;

  size: Effect.Effect<number, TrajectoryStoreError>;

  keys: Effect.Effect<ReadonlyArray<string>, TrajectoryStoreError>;

  has: (key: string) => Effect.Effect<boolean, TrajectoryStoreError>;

  isEmpty: Effect.Effect<boolean, TrajectoryStoreError>;
}

export const TrajectoryStore = Context.Service<TrajectoryStore, TrajectoryStore>()(
  "@trajs/core/TrajectoryStore",
);

export class TrajectoryStoreNotFound extends Data.TaggedError("TrajectoryStoreNotFound")<{
  readonly key: string;
}> {
  override get message(): string {
    return `No trajectory is stored at '${this.key}'`;
  }
}

export class TrajectoryStoreFailed extends Data.TaggedError("TrajectoryStoreFailed")<{
  readonly key: string | undefined;
  readonly cause: unknown;
}> {
  override get message(): string {
    return this.key === undefined
      ? `Failed to read or write the store: ${Formatter.format(this.cause)}`
      : `Failed to read or write '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

export type TrajectoryStoreErrorReason = TrajectoryStoreNotFound | TrajectoryStoreFailed;

export class TrajectoryStoreError extends Data.TaggedError("TrajectoryStoreError")<{
  readonly reason: TrajectoryStoreErrorReason;
}> {
  static readonly notFound = (key: string) =>
    new TrajectoryStoreError({ reason: new TrajectoryStoreNotFound({ key }) });

  static readonly from =
    (key: string | undefined) =>
    (cause: unknown): TrajectoryStoreError =>
      new TrajectoryStoreError({ reason: new TrajectoryStoreFailed({ key, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

// A store writes its files, so its options state the format it writes.
export type TrajectoryStoreOptions = Exchange.EncodeOptions;

const encodeFooter = Schema.encodeEffect(Exchange.FooterCodec);
const encodeEof = Schema.encodeEffect(Exchange.EofCodec);

const isEnd = (error: unknown): error is Exchange.End => error instanceof Exchange.End;

// A stored trajectory is an exchange file: its body bytes, then the footer and
// EOF bytes the encoder states once the trajectory ends.
const encodeBytes =
  <K extends Extkits.Any>(extkits: K, options: Exchange.EncodeOptions) =>
  <E, R>(trajectory: Trajectory.TrajectoryStream<K, E, R>) =>
    Exchange.encode(extkits)(trajectory, options).pipe(
      Stream.catchIf(isEnd, ({ footer, eof }) =>
        Stream.fromEffect(
          Effect.gen(function* () {
            const footerBytes = yield* encodeFooter(footer);
            const eofBytes = yield* encodeEof(eof);

            return ByteArray.concat([footerBytes, eofBytes]);
          }),
        ),
      ),
    );

const make = (
  options: TrajectoryStoreOptions,
): Effect.Effect<
  TrajectoryStore,
  never,
  BytesStore.ByteStore | Compress.Compress | Digest.Digest
> =>
  Effect.gen(function* () {
    const store = yield* BytesStore.ByteStore;
    const compress = yield* Compress.Compress;
    const digest = yield* Digest.Digest;

    const asStoreError = (key: string | undefined) =>
      Effect.mapError(TrajectoryStoreError.from(key));

    // The decoded parts read lazily, so the stream carries the services a read
    // needs: the digest it states its checks with, and the compression algorithm
    // it holds its parts in.
    const decoded = <K extends Extkits.Any>(
      extkits: K,
      key: string,
      bytes: Bytes.Bytes<BytesStore.ByteStoreError>,
    ): Effect.Effect<TrajectoryStoreDecoded<K>, TrajectoryStoreError> =>
      Exchange.decode(extkits)(bytes).pipe(
        Effect.provideService(Compress.Compress, compress),
        Effect.provideService(Digest.Digest, digest),
        Effect.mapError(TrajectoryStoreError.from(key)),
        Effect.map((value) =>
          // A pipe returns a new stream, so the footer fields are attached again.
          Object.assign(
            value.pipe(
              Stream.provideService(Compress.Compress, compress),
              Stream.provideService(Digest.Digest, digest),
              Stream.mapError(TrajectoryStoreError.from(key)),
            ),
            {
              crc: value.crc,
              compressionAlgorithm: value.compressionAlgorithm,
              digestAlgorithm: value.digestAlgorithm,
              digestLen: value.digestLen,
              metas: value.metas,
              digest: value.digest,
            } satisfies Exchange.Footer,
          ),
        ),
      );

    const get: TrajectoryStore["get"] = (extkits) => (key) =>
      store.has(key).pipe(
        asStoreError(key),
        Effect.flatMap((found) =>
          found
            ? store.get(key).pipe(
                asStoreError(key),
                Effect.flatMap((bytes) => decoded(extkits, key, bytes)),
              )
            : Effect.fail(TrajectoryStoreError.notFound(key)),
        ),
      );

    const write: TrajectoryStore["write"] = (extkits) => (key) => {
      const toBytes = encodeBytes(extkits, options);

      return Effect.succeed(
        Sink.fromTransform((upstream) => {
          const trajectory = Stream.fromPull(Effect.succeed(upstream));

          return toBytes(trajectory).pipe(
            Stream.run(store.write(key)),
            Effect.provideService(Compress.Compress, compress),
            Effect.provideService(Digest.Digest, digest),
            asStoreError(key),
            Effect.flatMap((bytes) => decoded(extkits, key, bytes)),
            Effect.map((decoded) => [decoded] as const),
          );
        }),
      );
    };

    const set: TrajectoryStore["set"] = (extkits) => (key, trajectory) =>
      write(extkits)(key).pipe(
        Effect.flatMap((sink) =>
          Stream.run(Stream.mapError(trajectory, TrajectoryStoreError.from(key)), sink),
        ),
      );

    return {
      get,
      set,
      write,
      remove: (key) => store.remove(key).pipe(asStoreError(key)),
      clear: store.clear.pipe(asStoreError(undefined)),
      clearPrefix: (prefix) => store.clearPrefix(prefix).pipe(asStoreError(undefined)),
      size: store.size.pipe(asStoreError(undefined)),
      keys: store.keys.pipe(asStoreError(undefined)),
      has: (key) => store.has(key).pipe(asStoreError(key)),
      isEmpty: store.isEmpty.pipe(asStoreError(undefined)),
    };
  });

export const layer = (
  options: TrajectoryStoreOptions = {},
): Layer.Layer<TrajectoryStore, never, BytesStore.ByteStore | Compress.Compress | Digest.Digest> =>
  Layer.effect(TrajectoryStore, make(options));
