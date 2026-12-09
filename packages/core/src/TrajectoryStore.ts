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
import { FileTypeId } from "#/internal/file.ts";
import * as Trajectory from "#/Trajectory.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface TrajectoryStore {
  get: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, TrajectoryStoreError, Extkits.DecodingServices<Extkits>>,
    TrajectoryStoreError
  >;

  set: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => <E, R>(
    key: string,
    trajectory: Trajectory.TrajectoryStream<Extkits, E, R>,
  ) => Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits, TrajectoryStoreError, Extkits.DecodingServices<Extkits>>,
    TrajectoryStoreError,
    R | Extkits.EncodingServices<Extkits>
  >;

  write: <Extkits extends Extkits.Any>(
    extkits: Extkits,
  ) => (
    key: string,
  ) => Effect.Effect<
    Sink.Sink<
      TrajectoryFile.TrajectoryFile<
        Extkits,
        TrajectoryStoreError,
        Extkits.DecodingServices<Extkits>
      >,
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

// A store both writes and reads its own files, so one set of options states the
// format for both directions.
export type TrajectoryStoreOptions = Exchange.EncodeOptions & Exchange.DecodeOptions;

const encodeChunk = Schema.encodeEffect(Exchange.ChunkCodec);
const encodeFooter = Schema.encodeEffect(Exchange.FooterCodec);
const encodeEof = Schema.encodeEffect(Exchange.EofCodec);

const isEnd = (error: unknown): error is Exchange.End => error instanceof Exchange.End;

// A stored trajectory is an exchange file: its chunk bytes, then the footer and
// EOF bytes the encoder states once the trajectory ends.
const encodeBytes =
  <K extends Extkits.Any>(extkits: K, options: Exchange.EncodeOptions) =>
  <E, R>(trajectory: Trajectory.TrajectoryStream<K, E, R>) =>
    Exchange.encode(extkits)(trajectory, options).pipe(
      // `mapEffect` passes the element index, which is not a parse option.
      Stream.mapEffect((chunk) => encodeChunk(chunk)),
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

    // The file reads its parts lazily, so it carries the services a read needs:
    // the digest it states its checks with, and the compression it holds its
    // parts in.
    const file = <K extends Extkits.Any>(
      extkits: K,
      key: string,
      bytes: Bytes.Bytes<BytesStore.ByteStoreError>,
    ): TrajectoryFile.TrajectoryFile<K, TrajectoryStoreError, Extkits.DecodingServices<K>> => {
      const decoded = Exchange.decode(extkits)(bytes, options);

      const read = <A, E>(
        effect: Effect.Effect<
          A,
          E,
          Extkits.DecodingServices<K> | Compress.Compress | Digest.Digest
        >,
      ): Effect.Effect<A, TrajectoryStoreError, Extkits.DecodingServices<K>> =>
        effect.pipe(
          Effect.provideService(Compress.Compress, compress),
          Effect.provideService(Digest.Digest, digest),
          Effect.mapError(TrajectoryStoreError.from(key)),
        );

      return {
        [FileTypeId]: FileTypeId,
        length: read(decoded.length),
        metas: read(decoded.metas),
        at: (index) => read(decoded.at(index)),
        atRange: (start, end) => read(decoded.atRange(start, end)),
      };
    };

    const get: TrajectoryStore["get"] = (extkits) => (key) =>
      store.has(key).pipe(
        asStoreError(key),
        Effect.flatMap((found) =>
          found
            ? store.get(key).pipe(
                asStoreError(key),
                Effect.map((bytes) => file(extkits, key, bytes)),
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
            Effect.map((bytes) => [file(extkits, key, bytes)] as const),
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
