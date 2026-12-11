import { Cache, Effect, Exit, Option } from "effect";

import * as internal from "#/internal/file.ts";
import type { PartsFile } from "#/internal/file.ts";

const defaultCapacity = 1024;

export const make = <Part, Meta, E, R>(
  self: PartsFile<Part, Meta, E, R>,
  capacity = defaultCapacity,
): PartsFile<Part, Meta, E, R> => {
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
      const parts: Array<Part> = [];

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

  return internal.make({
    length: self.length,
    // A cached file reads length through to the source, so it changes with it.
    changes: self.changes,
    metas: self.metas,
    at: (index) => Cache.get(cache, index),
    atRange,
  });
};
