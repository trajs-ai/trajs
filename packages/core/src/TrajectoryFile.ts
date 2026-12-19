import { Effect, Option, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import { type AnyFile, isFile, make as makeFile } from "#/internal/file.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export interface TrajectoryFile<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Trajectory.TrajectoryPart<Extkits>>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Trajectory.TrajectoryPartMeta>, E, R>;
}

export type UnknownTrajectoryFile<E = never, R = never> = TrajectoryFile<ExtensionKits.Empty, E, R>;

export const make = <Extkits extends ExtensionKits.Any, E = never, R = never>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Trajectory.TrajectoryPart<Extkits>>, TrajectoryError | E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, TrajectoryError | E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<Trajectory.TrajectoryPartMeta>, E, R>;
}): TrajectoryFile<Extkits, E, R> => makeFile(file);

// Retypes only: nothing is decoded, so a payload keeps whatever the writer produced.
// Declarations in `extkits` win over `self`'s on a shared tag.
export const withKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
  ) => TrajectoryFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    extkits: Kits,
  ): TrajectoryFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    _extkits: Kits,
  ): TrajectoryFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
  ) => TrajectoryFile<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    extkits: Kits,
  ): TrajectoryFile<Kits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    _extkits: Kits,
  ): TrajectoryFile<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const toStream: {
  (options?: {
    readonly chunkSize?: number;
  }): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
  ) => Trajectory.TrajectoryStream<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    options?: { readonly chunkSize?: number },
  ): Trajectory.TrajectoryStream<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    { chunkSize = 64 }: { readonly chunkSize?: number } = {},
  ): Trajectory.TrajectoryStream<Extkits, E, R> =>
    Effect.gen(function* () {
      const length = yield* self.length;
      const size = Math.max(1, Math.floor(chunkSize) || 0);

      return Stream.paginate(0, (start) => {
        const end = Math.min(start + size, length);

        return self
          .atRange(start, end)
          .pipe(
            Effect.map(
              (parts) => [parts, end < length ? Option.some(end) : Option.none<number>()] as const,
            ),
          );
      });
    }).pipe(Stream.unwrap),
);

export const filterByMeta: {
  <Extkits extends ExtensionKits.Any>(
    predicate: (meta: Trajectory.TrajectoryPartMeta) => boolean,
  ): <E, R, Kits extends Extkits = Extkits>(
    self: TrajectoryFile<Kits, E, R>,
  ) => TrajectoryFile<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (meta: Trajectory.TrajectoryPartMeta) => boolean,
  ): TrajectoryFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (meta: Trajectory.TrajectoryPartMeta) => boolean,
  ): TrajectoryFile<Extkits, E, R> =>
    fromSelection(
      self,
      self.metas.pipe(
        Effect.map((metas) => {
          const selected: Array<readonly [number, Trajectory.TrajectoryPartMeta]> = [];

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
  <Extkits extends ExtensionKits.Any>(
    predicate: (part: Trajectory.TrajectoryPart<Extkits>) => boolean,
  ): <E, R>(self: TrajectoryFile<Extkits, E, R>) => TrajectoryFile<Extkits, E | TrajectoryError, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (part: Trajectory.TrajectoryPart<Extkits>) => boolean,
  ): TrajectoryFile<Extkits, E | TrajectoryError, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (part: Trajectory.TrajectoryPart<Extkits>) => boolean,
  ): TrajectoryFile<Extkits, E | TrajectoryError, R> =>
    fromSelection(
      self,
      Effect.gen(function* () {
        const length = yield* self.length;
        const metas = yield* self.metas;
        const selected: Array<readonly [number, Trajectory.TrajectoryPartMeta]> = [];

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

export const cache: {
  (options?: {
    readonly capacity?: number;
  }): <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
  ) => TrajectoryFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    options?: { readonly capacity?: number },
  ): TrajectoryFile<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    { capacity }: { readonly capacity?: number } = {},
  ): TrajectoryFile<Extkits, E, R> => internal.make(self, capacity),
);

const fromSelection = <Extkits extends ExtensionKits.Any, E, E2, R>(
  self: Pick<TrajectoryFile<Extkits, E, R>, "at" | "atRange">,
  selection: Effect.Effect<ReadonlyArray<readonly [number, Trajectory.TrajectoryPartMeta]>, E2, R>,
): TrajectoryFile<Extkits, E | E2, R> => {
  const getSelection = selection.pipe(Effect.cached, Effect.runSync);

  return make({
    length: getSelection.pipe(Effect.map((items) => items.length)),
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

            const parts: Array<Trajectory.TrajectoryPart<Extkits>> = [];
            let rangeStart = first;
            let rangeEnd = first + 1;

            for (let i = from + 1; i < until; i++) {
              const sourceIndex = items[i]?.[0];

              if (sourceIndex === undefined) continue;

              if (sourceIndex === rangeEnd) {
                rangeEnd++;
              } else {
                parts.push(...(yield* self.atRange(rangeStart, rangeEnd)));
                rangeStart = sourceIndex;
                rangeEnd = sourceIndex + 1;
              }
            }

            parts.push(...(yield* self.atRange(rangeStart, rangeEnd)));

            return parts;
          }),
        ),
      ),
    metas: getSelection.pipe(Effect.map((items) => items.map(([, meta]) => meta))),
  });
};
