import { Effect, Option, Stream } from "effect";
import { dual } from "effect/Function";

import * as Extkits from "#/Extkits.ts";
import * as Session from "#/Session.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export interface SessionFile<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Session.SessionPartMetas>, E, R>;
}

const fromIndexes = <Extkits extends Extkits.Any, E, E2, R>(
  self: SessionFile<Extkits, E, R>,
  selection: Effect.Effect<ReadonlyArray<readonly [number, Session.SessionPartMetas]>, E2, R>,
): SessionFile<Extkits, E | E2, R> => {
  const getSelection = selection.pipe(Effect.cached, Effect.runSync);

  return {
    get length() {
      return getSelection.pipe(Effect.map((items) => items.length));
    },
    at: (index) =>
      getSelection.pipe(
        Effect.flatMap((items) => {
          const sourceIndex = items[index]?.[0];

          return sourceIndex === undefined ? Effect.succeedNone : self.at(sourceIndex);
        }),
      ),
    atRange: (start, end) =>
      getSelection.pipe(
        Effect.flatMap((items) =>
          Effect.gen(function* () {
            const from = Math.max(0, Math.trunc(start));
            const until = Math.min(items.length, Math.trunc(end));
            const first = items[from]?.[0];

            if (!(from < until) || first === undefined) return [];

            const parts: Array<Session.SessionParts<Extkits>> = [];
            let rangeStart = first;
            let rangeEnd = first + 1;

            for (let i = from + 1; i < until; i++) {
              const sourceIndex = items[i]?.[0];

              if (sourceIndex === undefined) continue;

              if (sourceIndex === rangeEnd) {
                rangeEnd++;
              } else {
                for (const part of yield* self.atRange(rangeStart, rangeEnd)) parts.push(part);
                rangeStart = sourceIndex;
                rangeEnd = sourceIndex + 1;
              }
            }

            for (const part of yield* self.atRange(rangeStart, rangeEnd)) parts.push(part);

            return parts;
          }),
        ),
      ),
    get metas() {
      return getSelection.pipe(Effect.map((items) => items.map(([, meta]) => meta)));
    },
  };
};

export const filterByMeta: {
  <Extkits extends Extkits.Any>(
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E, R>;
  <Extkits extends Extkits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends Extkits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R> =>
    fromIndexes(
      self,
      self.metas.pipe(
        Effect.map((metas) => {
          const selected: Array<readonly [number, Session.SessionPartMetas]> = [];

          for (let i = 0; i < metas.length; i++) {
            const meta = metas[i];

            if (meta !== undefined && predicate(meta)) selected.push([i, meta]);
          }

          return selected;
        }),
      ),
    ),
);

export const filter: {
  <Extkits extends Extkits.Any>(
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E | TrajectoryError, R>;
  <Extkits extends Extkits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E | TrajectoryError, R>;
} = dual(
  2,
  <Extkits extends Extkits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E | TrajectoryError, R> =>
    fromIndexes(
      self,
      Effect.gen(function* () {
        const length = yield* self.length;
        const metas = yield* self.metas;
        const selected: Array<readonly [number, Session.SessionPartMetas]> = [];

        for (let start = 0; start < length; start += 64) {
          const chunk = yield* self.atRange(start, Math.min(start + 64, length));

          for (let i = 0; i < chunk.length; i++) {
            const part = chunk[i];
            const meta = metas[start + i];

            if (part !== undefined && meta !== undefined && predicate(part)) {
              selected.push([start + i, meta]);
            }
          }
        }

        return selected;
      }),
    ),
);

export const asStream = <Extkits extends Extkits.Any, E = never, R = never>(
  file: SessionFile<Extkits, E, R>,
  { chunkSize = 64 }: { chunkSize?: number } = {},
): Session.SessionStream<Extkits, E, R> =>
  Effect.gen(function* () {
    const length = yield* file.length;
    const size = Math.max(1, Math.floor(chunkSize) || 0);

    return Stream.paginate(0, (start) => {
      const end = Math.min(start + size, length);

      return file
        .atRange(start, end)
        .pipe(
          Effect.map(
            (parts) => [parts, end < length ? Option.some(end) : Option.none<number>()] as const,
          ),
        );
    });
  }).pipe(Stream.unwrap);
