import { Effect, Option, Schema, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";

import * as ExtensionKits from "#/ExtensionKits.ts";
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

// A uuid names one part, so the bodies sit under their uuid and the index keeps
// the order a reader walks them in.
export const cache =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.TrajectoryStream<Extkits, E, R>,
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
            // The round trip strips the body fields before the index retains the meta.
            const meta = yield* encodeMeta(part).pipe(Effect.flatMap(decodeMeta));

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

      return TrajectoryFile.make({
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
    });

// The file closes over the store, so providing it here covers every read.
export const cacheInMemory =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.TrajectoryStream<Extkits, E, R>,
  ): Effect.Effect<
    TrajectoryFile.TrajectoryFile<
      Extkits,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError,
      ExtensionKits.DecodingServices<Extkits>
    >,
    TrajectoryError | E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    R | ExtensionKits.EncodingServices<Extkits>
  > =>
    cache(extkits)(stream).pipe(Effect.provide(KeyValueStore.layerMemory));
