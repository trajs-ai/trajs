import { Effect, Option, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import { type AnyFile, isFile, make as makeFile } from "#/internal/file.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";
import * as TrajectoryStream from "#/TrajectoryStream.ts";

export interface TrajectoryFile<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<TrajectoryParts.TrajectoryParts<Extkits>>, E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<TrajectoryParts.TrajectoryArray<Extkits>, E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<TrajectoryParts.TrajectoryPartMeta>, E, R>;
}

export type UnknownTrajectoryFile<E = never, R = never> = TrajectoryFile<ExtensionKits.Empty, E, R>;

export const make = <Extkits extends ExtensionKits.Any, E = never, R = never>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<TrajectoryParts.TrajectoryParts<Extkits>>, E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<TrajectoryParts.TrajectoryArray<Extkits>, E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<TrajectoryParts.TrajectoryPartMeta>, E, R>;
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
  ) => TrajectoryStream.TrajectoryStream<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    options?: { readonly chunkSize?: number },
  ): TrajectoryStream.TrajectoryStream<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    { chunkSize = 64 }: { readonly chunkSize?: number } = {},
  ): TrajectoryStream.TrajectoryStream<Extkits, E, R> =>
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
    predicate: (meta: TrajectoryParts.TrajectoryPartMeta) => boolean,
  ): <E, R>(self: TrajectoryFile<Extkits, E, R>) => TrajectoryFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (meta: TrajectoryParts.TrajectoryPartMeta) => boolean,
  ): TrajectoryFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (meta: TrajectoryParts.TrajectoryPartMeta) => boolean,
  ): TrajectoryFile<Extkits, E, R> =>
    fromSelection(
      self,
      self.metas.pipe(
        Effect.map((metas) => {
          const selected: Array<readonly [number, TrajectoryParts.TrajectoryPartMeta]> = [];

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
    predicate: (part: TrajectoryParts.TrajectoryParts<Extkits>) => boolean,
  ): <E, R>(self: TrajectoryFile<Extkits, E, R>) => TrajectoryFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (part: TrajectoryParts.TrajectoryParts<Extkits>) => boolean,
  ): TrajectoryFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile<Extkits, E, R>,
    predicate: (part: TrajectoryParts.TrajectoryParts<Extkits>) => boolean,
  ): TrajectoryFile<Extkits, E, R> =>
    fromSelection(
      self,
      Effect.gen(function* () {
        const length = yield* self.length;
        const metas = yield* self.metas;
        const selected: Array<readonly [number, TrajectoryParts.TrajectoryPartMeta]> = [];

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
  selection: Effect.Effect<
    ReadonlyArray<readonly [number, TrajectoryParts.TrajectoryPartMeta]>,
    E2,
    R
  >,
): TrajectoryFile<Extkits, E | E2, R> =>
  internal.make({
    selection,
    at: (index) => self.at(index),
    atRange: (start, end) => self.atRange(start, end),
  });
