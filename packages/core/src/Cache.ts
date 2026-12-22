import { Array as Arr, Effect, Option, Schema, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";
import * as uuid from "uuid";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import * as Trajectory from "#/Trajectory.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

const IndexEntry = Schema.Struct({
  uuid: Schema.String,
  meta: Trajectory.TrajectoryPartMeta,
});

const encodeMeta = Schema.encodeEffect(Trajectory.TrajectoryPartMeta);

const decodeMeta = Schema.decodeEffect(Trajectory.TrajectoryPartMeta);

const metaOf = <Extkits extends ExtensionKits.Any>(part: Trajectory.TrajectoryParts<Extkits>) =>
  encodeMeta(part).pipe(Effect.flatMap(decodeMeta));

export interface CacheOptions {
  readonly capacity?: number;
}

export const cacheStreams =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.Trajectory<Extkits, E, R>,
    options: CacheOptions = {},
  ): Effect.Effect<
    {
      readonly stream: Trajectory.Trajectory<
        Extkits,
        E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        R | ExtensionKits.EncodingServices<Extkits>
      >;
      readonly file: TrajectoryFile.TrajectoryFile<
        Extkits,
        KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        ExtensionKits.DecodingServices<Extkits>
      >;
    },
    KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits>
  > =>
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore;
      const prefix = `cache/${uuid.v7()}/`;

      const parts = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(store, `${prefix}part/`),
        Trajectory.TrajectoryParts(extkits),
      );

      const index = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(store, `${prefix}index/`),
        IndexEntry,
      );

      let position = yield* index.size;

      const cachedStream = stream.pipe(
        Stream.tap((part) =>
          Effect.gen(function* () {
            const meta = yield* metaOf(part);

            yield* parts.set(part.uuid, part);
            yield* index.set(String(position), { uuid: part.uuid, meta });

            position++;
          }),
        ),
      );

      const file = TrajectoryFile.make({
        length: index.size,
        at: (position) =>
          index.get(String(position)).pipe(
            Effect.flatMap(
              Option.match({
                onNone: () => Effect.succeedNone,
                onSome: (entry) => parts.get(entry.uuid),
              }),
            ),
          ),
        metas: Effect.gen(function* () {
          const length = yield* index.size;
          const metas: Array<Trajectory.TrajectoryPartMeta> = [];

          for (let position = 0; position < length; position++) {
            const entry = yield* index.get(String(position));

            if (Option.isSome(entry)) metas.push(entry.value.meta);
          }

          return metas;
        }),
      });

      return { stream: cachedStream, file: internal.make(file, options.capacity) };
    });

export const cache =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.Trajectory<Extkits, E, R>,
    options: CacheOptions = {},
  ): Effect.Effect<
    TrajectoryFile.TrajectoryFile<
      Extkits,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError,
      ExtensionKits.DecodingServices<Extkits>
    >,
    E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    R | KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits>
  > =>
    Effect.gen(function* () {
      const { stream: cachedStream, file } = yield* cacheStreams(extkits)(stream, options);

      yield* cachedStream.pipe(Stream.runDrain);

      return file;
    });

export const cacheInMemory = <Extkits extends ExtensionKits.Any, E, R>(
  stream: Trajectory.Trajectory<Extkits, E, R>,
): Effect.Effect<TrajectoryFile.TrajectoryFile<Extkits>, E | Schema.SchemaError, R> =>
  Effect.gen(function* () {
    const parts = yield* stream.pipe(Stream.runCollect);
    const metas = yield* Effect.forEach(parts, metaOf);

    return TrajectoryFile.make({
      length: Effect.succeed(parts.length),
      at: (position) => Effect.succeed(Arr.get(parts, position)),
      metas: Effect.succeed(metas),
    });
  });
