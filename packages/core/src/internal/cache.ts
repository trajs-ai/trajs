import { Cache, Context, Effect, Exit, Option } from "effect";

import * as internal from "#/internal/file.ts";
import type { PartsFile } from "#/internal/file.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

const defaultCapacity = 1024;

interface Selection<Part, Meta, E, E2, R> {
  readonly selection: Effect.Effect<ReadonlyArray<readonly [number, Meta]>, E2, R>;
  readonly at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>;
  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<Iterable<Part>, TrajectoryError | E, R>;
}

export const make = <Part, Meta, E, R, E2 = never>(
  self: PartsFile<Part, Meta, E, R> | Selection<Part, Meta, E, E2, R>,
  capacity = defaultCapacity,
): PartsFile<Part, Meta, E | E2, R> =>
  internal.FileTypeId in self ? byPosition(self, capacity) : fromSelection(self);

const initialize = <A>(create: Effect.Effect<A>): Effect.Effect<A> => {
  let ready: Effect.Effect<A> | undefined;

  const first = create.pipe(
    Effect.flatMap((value) => {
      ready ??= Effect.succeed(value);

      return ready;
    }),
  );

  return Effect.suspend(() => ready ?? first);
};

const byPosition = <Part, Meta, E, R>(
  self: PartsFile<Part, Meta, E, R>,
  capacity: number,
): PartsFile<Part, Meta, E, R> => {
  // Cache.makeWith captures its construction context even in lookup mode.
  const getCache = Cache.makeWith(self.at, {
    capacity: Math.max(1, Math.floor(capacity) || 0),
    timeToLive: (exit) => (Exit.isSuccess(exit) ? Infinity : 0),
    requireServicesAt: "lookup",
  }).pipe(Effect.updateContext<never, never>(Context.empty), initialize);

  const atRange = (start: number, end: number) =>
    Effect.gen(function* () {
      const cache = yield* getCache;
      const length = yield* self.length;
      const from = Math.max(0, Math.trunc(start));
      const until = Math.min(length, Math.trunc(end));
      const parts: Array<Part> = [];

      let index = from;

      while (index < until) {
        const cached = yield* Cache.getSuccess(cache, index);

        if (Option.isSome(cached)) {
          if (Option.isSome(cached.value)) parts.push(cached.value.value);
          index++;
          continue;
        }

        let runEnd = index + 1;

        while (runEnd < until) {
          if (Option.isSome(yield* Cache.getSuccess(cache, runEnd))) break;
          runEnd++;
        }

        const fetched = yield* self.atRange(index, runEnd);

        for (let offset = 0; offset < fetched.length; offset++) {
          const part = fetched[offset];
          parts.push(part);
          yield* Cache.set(cache, index + offset, Option.some(part));
        }

        index = runEnd;
      }

      return parts;
    });

  return internal.make({
    length: self.length,
    changes: self.changes,
    metas: self.metas,
    at: (index) => getCache.pipe(Effect.flatMap((cache) => Cache.get(cache, index))),
    atRange,
  });
};

const fromSelection = <Part, Meta, E, E2, R>(
  self: Selection<Part, Meta, E, E2, R>,
): PartsFile<Part, Meta, E | E2, R> => {
  const getSelection = self.selection.pipe(Effect.cached, initialize, Effect.flatten);

  return internal.make({
    length: getSelection.pipe(Effect.map((items) => items.length)),
    at: (index) =>
      getSelection.pipe(
        Effect.flatMap((items) => {
          const sourceIndex = items[index]?.[0];

          return sourceIndex === undefined ? Effect.succeedNone : self.at(sourceIndex);
        }),
      ),
    atRange: (start, end) =>
      Effect.gen(function* () {
        const items = yield* getSelection;
        const from = Math.max(0, Math.trunc(start));
        const until = Math.min(items.length, Math.trunc(end));
        const parts: Array<Part> = [];

        let index = from;

        while (index < until) {
          const first = items[index][0];
          let next = first + 1;

          index++;

          while (index < until && items[index][0] === next) {
            index++;
            next++;
          }

          for (const part of yield* self.atRange(first, next)) parts.push(part);
        }

        return parts;
      }),
    metas: getSelection.pipe(Effect.map((items) => items.map(([, meta]) => meta))),
  });
};
