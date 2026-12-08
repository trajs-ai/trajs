import { Cache, Effect, Exit, Option } from "effect";

import type { TrajectoryError } from "#/TrajectoryError.ts";

export interface PartsFile<A, Meta, E, R> {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (index: number) => Effect.Effect<Option.Option<A>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<A>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}

const defaultCapacity = 1024;

export const make = <A, Meta, E, R>(
  self: PartsFile<A, Meta, E, R>,
  capacity = defaultCapacity,
): PartsFile<A, Meta, E, R> => {
  const cache = Cache.makeWith(self.at, {
    capacity: Math.max(1, Math.floor(capacity) || 0),
    // A failed read is retried rather than retained.
    timeToLive: (exit) => (Exit.isSuccess(exit) ? Infinity : 0),
    requireServicesAt: "lookup",
  }).pipe(Effect.runSync);

  const atRange = (start: number, end: number) =>
    Effect.gen(function* () {
      const length = yield* self.length;
      const from = Math.max(0, Math.trunc(start));
      const until = Math.min(length, Math.trunc(end));
      const parts: Array<A> = [];

      let index = from;

      while (index < until) {
        const cached = yield* Cache.getSuccess(cache, index);

        if (Option.isSome(cached)) {
          if (Option.isSome(cached.value)) parts.push(cached.value.value);
          index++;
          continue;
        }

        // Read one run for the parts the cache lacks, so a warm range decodes only its misses.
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

  return {
    length: self.length,
    metas: self.metas,
    at: (index) => Cache.get(cache, index),
    atRange,
  };
};
