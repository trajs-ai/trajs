import { Array as Arr, Effect, Option, Schema, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

// A part sits at a position, so the index states where its uuid sits in the file.
const IndexEntry = Schema.Struct({
  uuid: Schema.String,
  meta: Trajectory.TrajectoryPartMeta,
});

const encodeMeta = Schema.encodeEffect(Trajectory.TrajectoryPartMeta);

const decodeMeta = Schema.decodeEffect(Trajectory.TrajectoryPartMeta);

// The round trip strips the body fields before a file retains the meta.
const metaOf = <Extkits extends ExtensionKits.Any>(part: Trajectory.TrajectoryPart<Extkits>) =>
  encodeMeta(part).pipe(Effect.flatMap(decodeMeta));

// A cached file holds 1024 parts in memory by default.
export interface CacheOptions {
  readonly capacity?: number;
}

// A uuid names one part, so the bodies sit under their uuid and the index keeps
// the order a reader walks them in.
export const cache =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.TrajectoryStream<Extkits, E, R>,
    options: CacheOptions = {},
  ): Effect.Effect<
    TrajectoryFile.TrajectoryFile<
      Extkits,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError,
      ExtensionKits.DecodingServices<Extkits>
    >,
    TrajectoryError | E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    R | KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits>
  > =>
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore;

      const parts = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(store, "part/"),
        Trajectory.TrajectoryPart(extkits),
      );

      const index = KeyValueStore.toSchemaStore(KeyValueStore.prefix(store, "index/"), IndexEntry);

      // A cache that already holds parts continues after the last position, so a
      // replay adds to the file instead of overwriting it.
      const next = yield* index.size;

      yield* Stream.runFoldEffect(
        stream,
        () => next,
        (position, part) =>
          Effect.gen(function* () {
            const meta = yield* metaOf(part);

            yield* parts.set(part.uuid, part);
            yield* index.set(String(position), { uuid: part.uuid, meta });

            return position + 1;
          }),
      );

      const at = (position: number) =>
        index.get(String(position)).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.succeedNone,
              onSome: (entry) => parts.get(entry.uuid),
            }),
          ),
        );

      const file = TrajectoryFile.make({
        length: index.size,
        at,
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

      // A reader revisits scattered positions, so the parts it read last stay in
      // memory and only the misses reach the store.
      return internal.make(file, options.capacity);
    });

// An in-memory file holds the parts the stream read, so it needs no store and no
// codec. The kits state the part type of the file.
export const cacheInMemory =
  <Extkits extends ExtensionKits.Any>(_extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.TrajectoryStream<Extkits, E, R>,
  ): Effect.Effect<
    TrajectoryFile.TrajectoryFile<Extkits>,
    TrajectoryError | E | Schema.SchemaError,
    R
  > =>
    Effect.gen(function* () {
      const parts: Array<Trajectory.TrajectoryPart<Extkits>> = [];
      const metas: Array<Trajectory.TrajectoryPartMeta> = [];

      yield* Stream.runForEach(stream, (part) =>
        metaOf(part).pipe(
          Effect.map((meta) => {
            parts.push(part);
            metas.push(meta);
          }),
        ),
      );

      return TrajectoryFile.make({
        length: Effect.succeed(parts.length),
        at: (position) => Effect.succeed(Arr.get(parts, position)),
        metas: Effect.succeed(metas),
      });
    });
