import {
  Array as Arr,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Ref,
  Schema,
  Stream,
} from "effect";
import { KeyValueStore } from "effect/persistence";
import type * as Scope from "effect/Scope";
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

const defaultCapacity = 1024;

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
      readonly file: TrajectoryFile.TrajectoryFile<
        Extkits,
        KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        ExtensionKits.DecodingServices<Extkits>
      >;
      readonly awaitPart: (
        uuid: string,
      ) => Effect.Effect<
        boolean,
        E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        R | ExtensionKits.EncodingServices<Extkits>
      >;
      readonly done: Effect.Effect<
        void,
        E | KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        R | ExtensionKits.EncodingServices<Extkits>
      >;
    },
    KeyValueStore.KeyValueStoreError | Schema.SchemaError,
    KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits> | R | Scope.Scope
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

      const waiters = new Map<string, Set<Deferred.Deferred<void>>>();
      const persistedLength = yield* index.size;
      const capacity = Math.max(1, Math.floor(options.capacity ?? defaultCapacity) || 0);

      const state = yield* Ref.make({
        length: persistedLength,
        persistedLength,
        recent: new Map<number, Trajectory.TrajectoryParts<Extkits>>(),
        recentByUuid: new Map<string, number>(),
        pending: new Map<
          number,
          {
            readonly part: Trajectory.TrajectoryParts<Extkits>;
            readonly meta: Trajectory.TrajectoryPartMeta;
          }
        >(),
        pendingByUuid: new Map<string, number>(),
      });

      const persistQueue = yield* Queue.bounded<
        | {
            readonly position: number;
            readonly part: Trajectory.TrajectoryParts<Extkits>;
            readonly meta: Trajectory.TrajectoryPartMeta;
          }
        | undefined
      >(capacity);

      const persistFiber = yield* Effect.gen(function* () {
        while (true) {
          const pending = yield* Queue.take(persistQueue);

          if (pending === undefined) return;

          const { position, part, meta } = pending;

          yield* parts.set(part.uuid, part);
          yield* index.set(String(position), { uuid: part.uuid, meta });
          yield* Ref.update(state, (current) => {
            current.pending.delete(position);
            current.pendingByUuid.delete(part.uuid);

            return { ...current, persistedLength: position + 1 };
          });
        }
      }).pipe(Effect.forkScoped);

      const waitForPersistFailure = Fiber.join(persistFiber).pipe(
        Effect.flatMap(() => Effect.never),
      );

      const cacheFiber = yield* Stream.runForEach(stream, (part) =>
        Effect.gen(function* () {
          const meta = yield* metaOf(part);
          const position = yield* Ref.get(state).pipe(Effect.map((current) => current.length));

          yield* Ref.update(state, (current) => {
            current.recent.set(position, part);
            current.recentByUuid.set(part.uuid, position);

            if (current.recent.size > capacity) {
              const oldestPosition = current.recent.keys().next().value;

              if (oldestPosition !== undefined) {
                const oldestPart = current.recent.get(oldestPosition);

                current.recent.delete(oldestPosition);

                if (oldestPart !== undefined) current.recentByUuid.delete(oldestPart.uuid);
              }
            }

            current.pending.set(position, { part, meta });
            current.pendingByUuid.set(part.uuid, position);

            return { ...current, length: position + 1 };
          });

          const waiting = waiters.get(part.uuid);

          if (waiting !== undefined) {
            waiters.delete(part.uuid);
            yield* Effect.forEach(waiting, (deferred) => Deferred.succeed(deferred, undefined), {
              discard: true,
            });
          }

          const offered = yield* Queue.offer(persistQueue, { position, part, meta }).pipe(
            Effect.race(waitForPersistFailure),
          );

          if (!offered) yield* Fiber.join(persistFiber);
        }),
      ).pipe(
        Effect.ensuring(
          Queue.offer(persistQueue, undefined).pipe(
            Effect.race(Fiber.await(persistFiber).pipe(Effect.as(true))),
            Effect.asVoid,
          ),
        ),
        Effect.forkScoped,
      );

      const file = TrajectoryFile.make<
        Extkits,
        KeyValueStore.KeyValueStoreError | Schema.SchemaError,
        ExtensionKits.DecodingServices<Extkits>
      >({
        length: Ref.get(state).pipe(Effect.map((current) => current.length)),
        at: (position) =>
          Effect.gen(function* () {
            const current = yield* Ref.get(state);

            if (position < 0 || position >= current.length)
              return Option.none<Trajectory.TrajectoryParts<Extkits>>();

            const pending = current.pending.get(position);

            if (pending !== undefined)
              return Option.some<Trajectory.TrajectoryParts<Extkits>>(pending.part);

            const recent = current.recent.get(position);

            if (recent !== undefined)
              return Option.some<Trajectory.TrajectoryParts<Extkits>>(recent);

            const entry = yield* index.get(String(position));

            if (Option.isNone(entry)) return Option.none<Trajectory.TrajectoryParts<Extkits>>();

            return yield* parts.get(entry.value.uuid);
          }),
        metas: Effect.gen(function* () {
          const current = yield* Ref.get(state);
          const pending = new Map(current.pending);
          const metas: Array<Trajectory.TrajectoryPartMeta> = [];

          for (let position = 0; position < current.persistedLength; position++) {
            const entry = yield* index.get(String(position));

            if (Option.isSome(entry)) metas.push(entry.value.meta);
          }

          for (let position = current.persistedLength; position < current.length; position++) {
            const entry = pending.get(position);

            if (entry !== undefined) metas.push(entry.meta);
          }

          return metas;
        }),
      });

      const awaitPart = (partUuid: string) =>
        Effect.suspend(() => {
          const deferred = Deferred.makeUnsafe<void>();
          const pending = waiters.get(partUuid);

          if (pending === undefined) waiters.set(partUuid, new Set([deferred]));
          else pending.add(deferred);

          return Effect.gen(function* () {
            const current = yield* Ref.get(state);

            if (current.pendingByUuid.has(partUuid) || current.recentByUuid.has(partUuid))
              return true;

            return yield* Effect.race(
              Deferred.await(deferred).pipe(Effect.as(true)),
              Fiber.join(cacheFiber).pipe(
                Effect.flatMap(() => Fiber.join(persistFiber)),
                Effect.flatMap(() => parts.has(partUuid)),
              ),
            );
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                const pending = waiters.get(partUuid);

                if (pending === undefined) return;

                pending.delete(deferred);

                if (pending.size === 0) waiters.delete(partUuid);
              }),
            ),
          );
        });

      const done = Effect.gen(function* () {
        const [cacheResult, persistResult] = yield* Effect.all([
          Fiber.await(cacheFiber),
          Fiber.await(persistFiber),
        ]);

        yield* Exit.match(cacheResult, {
          onFailure: Effect.failCause,
          onSuccess: Effect.succeed,
        });
        yield* Exit.match(persistResult, {
          onFailure: Effect.failCause,
          onSuccess: Effect.succeed,
        });
      });

      return {
        file: internal.make(file, options.capacity),
        awaitPart,
        done,
      };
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
      const cached = yield* cacheStreams(extkits)(stream, options);

      yield* cached.done;

      return cached.file;
    }).pipe(Effect.scoped);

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
