import { Array as Arr, Effect, Option, Predicate, Schema, Semaphore, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";
import * as uuid from "uuid";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as Trajectory from "#/Trajectory.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

const defaultCapacity = 1024;

const metaOf = <Extkits extends ExtensionKits.Any>(
  part: Trajectory.TrajectoryParts<Extkits>,
): Trajectory.TrajectoryPartMeta =>
  Predicate.isTagged(part, "Session")
    ? Trajectory.SessionPartMeta.make({
        uuid: part.uuid,
        session: SessionExtension.toSessionMeta(part.session),
      })
    : Session.toMeta(part);

export interface CacheOptions {
  readonly capacity?: number;
}

export const cache =
  <Extkits extends ExtensionKits.Any>(extkits: Extkits) =>
  <E, R>(
    stream: Trajectory.Trajectory<Extkits, E, R> = Stream.empty,
    { capacity }: CacheOptions = { capacity: defaultCapacity },
  ): Effect.Effect<
    TrajectoryFile.WritableTrajectoryFile<
      Extkits,
      KeyValueStore.KeyValueStoreError | Schema.SchemaError,
      ExtensionKits.DecodingServices<Extkits>
    >,
    E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    R | KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits>
  > =>
    Effect.gen(function* () {
      const context = yield* Effect.context<ExtensionKits.EncodingServices<Extkits>>();

      const store = yield* KeyValueStore.KeyValueStore;
      const lock = yield* Semaphore.make(1);
      const prefix = `cache/${uuid.v7()}/`;

      const parts = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(store, `${prefix}part/`),
        Trajectory.TrajectoryParts(extkits),
      );

      const size = Math.max(1, Math.floor(capacity ?? defaultCapacity) || 0);
      const metas: Array<Trajectory.TrajectoryPartMeta> = [];
      let memory = new Map<number, Trajectory.TrajectoryParts<Extkits>>();

      const persist = (index: number, part: Trajectory.TrajectoryParts<Extkits>) =>
        parts.set(String(index), part).pipe(Effect.provideContext(context));

      const cachePart = (index: number, part: Trajectory.TrajectoryParts<Extkits>) =>
        Effect.gen(function* () {
          if (!memory.has(index) && memory.size >= size) {
            const oldest = memory.entries().next().value;

            if (oldest !== undefined) {
              yield* persist(oldest[0], oldest[1]);
              memory.delete(oldest[0]);
            }
          }

          memory.delete(index);
          memory.set(index, part);
        });

      const readAt = (index: number) =>
        Effect.gen(function* () {
          if (!Number.isSafeInteger(index) || index < 0) {
            return Option.none<Trajectory.TrajectoryParts<Extkits>>();
          }

          if (index >= metas.length) return Option.none<Trajectory.TrajectoryParts<Extkits>>();

          const cached = memory.get(index);

          if (cached !== undefined) {
            yield* cachePart(index, cached);

            return Option.some(cached);
          }

          const stored = yield* parts.get(String(index));

          if (Option.isNone(stored)) return stored;

          const part = stored.value;

          yield* cachePart(index, part);

          return Option.some(part);
        });

      const appendPart = (part: Trajectory.TrajectoryParts<Extkits>) =>
        Effect.gen(function* () {
          const meta = metaOf(part);
          const index = metas.length;

          yield* cachePart(index, part);
          metas.push(meta);
        });

      const set = (index: number, part: Trajectory.TrajectoryParts<Extkits>) =>
        Effect.gen(function* () {
          if (!Number.isSafeInteger(index) || index < 0 || index >= metas.length) return;

          const meta = metaOf(part);

          yield* cachePart(index, part);
          metas[index] = meta;
        }).pipe(Semaphore.withPermit(lock));

      const append = (part: Trajectory.TrajectoryParts<Extkits>) =>
        appendPart(part).pipe(Semaphore.withPermit(lock));

      const concat = (parts: Trajectory.TrajectoryArray<Extkits>) =>
        Effect.forEach(parts, appendPart, { discard: true }).pipe(Semaphore.withPermit(lock));

      yield* stream.pipe(Stream.runForEach(appendPart));

      const file = TrajectoryFile.make<
        Extkits,
        KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        ExtensionKits.DecodingServices<Extkits>
      >({
        length: Effect.sync(() => metas.length).pipe(Semaphore.withPermit(lock)),
        at: (index) => readAt(index).pipe(Semaphore.withPermit(lock)),
        atRange: (start, end) =>
          Effect.gen(function* () {
            const from = Math.max(0, Math.trunc(start));
            const until = Math.min(metas.length, Math.trunc(end));
            const parts: Array<Trajectory.TrajectoryParts<Extkits>> = [];

            for (let index = from; index < until; index++) {
              const part = yield* readAt(index);

              if (Option.isSome(part)) parts.push(part.value);
            }

            return parts;
          }).pipe(Semaphore.withPermit(lock)),
        metas: Effect.sync(() => [...metas]).pipe(Semaphore.withPermit(lock)),
      });

      return Object.assign(file, { set, append, concat });
    });

export const cacheInMemory = <Extkits extends ExtensionKits.Any, E, R>(
  stream: Trajectory.Trajectory<Extkits, E, R>,
): Effect.Effect<TrajectoryFile.TrajectoryFile<Extkits>, E | Schema.SchemaError, R> =>
  Effect.gen(function* () {
    const parts = yield* stream.pipe(Stream.runCollect);
    const metas = parts.map(metaOf);

    return TrajectoryFile.make({
      length: Effect.succeed(parts.length),
      at: (position) => Effect.succeed(Arr.get(parts, position)),
      metas: Effect.succeed(metas),
    });
  });
