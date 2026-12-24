import {
  Array as Arr,
  Cache,
  Context,
  Effect,
  Exit,
  Option,
  Predicate,
  type Schema,
  Semaphore,
  Stream,
} from "effect";
import { KeyValueStore } from "effect/persistence";
import * as uuid from "uuid";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as Session from "#/Session.ts";
import * as SessionExtension from "#/SessionExtension.ts";
import * as Trajectory from "#/Trajectory.ts";
import * as TrajectoryFile from "#/TrajectoryFile.ts";

const defaultCapacity = 1024;

type CacheError = KeyValueStore.KeyValueStoreError | Schema.SchemaError;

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
    { capacity = defaultCapacity }: CacheOptions = {},
  ): Effect.Effect<
    TrajectoryFile.WritableTrajectoryFile<
      Extkits,
      CacheError,
      ExtensionKits.DecodingServices<Extkits>
    >,
    E | CacheError,
    R | KeyValueStore.KeyValueStore | ExtensionKits.EncodingServices<Extkits>
  > =>
    Effect.gen(function* () {
      type Part = Trajectory.TrajectoryParts<Extkits>;

      const context = yield* Effect.context<ExtensionKits.EncodingServices<Extkits>>();
      const store = yield* KeyValueStore.KeyValueStore;

      const parts = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(store, `cache/${uuid.v7()}/part/`),
        Trajectory.TrajectoryParts(extkits),
      );

      const memory = yield* Cache.makeWith((index: number) => parts.get(String(index)), {
        capacity: Math.max(1, Math.floor(capacity) || 0),
        timeToLive: (exit) => (Exit.isSuccess(exit) && Option.isSome(exit.value) ? Infinity : 0),
        requireServicesAt: "lookup",
      }).pipe(Effect.updateContext<never, never>(Context.empty));

      const metas: Array<Trajectory.TrajectoryPartMeta> = [];

      const write = (index: number, part: Part) => {
        const meta = metaOf(part);

        return parts.set(String(index), part).pipe(
          Effect.provideContext(context),
          Effect.onExitIf(Exit.isSuccess, () => {
            metas[index] = meta;

            return Cache.set(memory, index, Option.some(part));
          }),
        );
      };

      const append = (part: Part) => Effect.suspend(() => write(metas.length, part));

      yield* stream.pipe(
        Stream.runForEach(append),
        Effect.onExitIf(Exit.isFailure, () => parts.clear),
      );

      const hasIndex = (index: number) =>
        Number.isSafeInteger(index) && index >= 0 && index < metas.length;

      const source = TrajectoryFile.make({
        length: Effect.sync(() => metas.length),
        at: (index) => Cache.get(memory, index),
        metas: Effect.sync(() => metas.slice()),
      });

      // One permit spans a whole range, so concurrent writes cannot mix versions.
      const lock = yield* Semaphore.make(1);
      const withPermit = Semaphore.withPermit(lock);

      const file = TrajectoryFile.make({
        length: source.length.pipe(withPermit),
        at: (index) =>
          Effect.suspend(() => (hasIndex(index) ? source.at(index) : Effect.succeedNone)).pipe(
            withPermit,
          ),
        atRange: (start, end) => source.atRange(start, end).pipe(withPermit),
        metas: source.metas.pipe(withPermit),
      });

      return Object.assign(file, {
        set: (index: number, part: Part) =>
          Effect.suspend(() => (hasIndex(index) ? write(index, part) : Effect.void)).pipe(
            withPermit,
          ),
        append: (part: Part) => append(part).pipe(withPermit),
        concat: (parts: Trajectory.TrajectoryArray<Extkits>) =>
          Effect.forEach(parts, append, { discard: true }).pipe(withPermit),
      });
    });

export const cacheInMemory = <Extkits extends ExtensionKits.Any, E, R>(
  stream: Trajectory.Trajectory<Extkits, E, R>,
): Effect.Effect<TrajectoryFile.TrajectoryFile<Extkits>, E | Schema.SchemaError, R> =>
  Effect.gen(function* () {
    const metas: Array<Trajectory.TrajectoryPartMeta> = [];

    const parts = yield* stream.pipe(
      Stream.runFold(Arr.empty<Trajectory.TrajectoryParts<Extkits>>, (parts, part) => {
        parts.push(part);
        metas.push(metaOf(part));

        return parts;
      }),
    );

    return TrajectoryFile.make({
      length: Effect.succeed(parts.length),
      at: (index) => Effect.succeed(Arr.get(parts, index)),
      atRange: (start, end) =>
        Effect.sync(() => (start < end ? parts.slice(Math.max(0, start), Math.max(0, end)) : [])),
      metas: Effect.succeed(metas),
    });
  });
