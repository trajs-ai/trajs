import { Effect, Option, Predicate, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import { type AnyFile, isFile, make as makeFile } from "#/internal/file.ts";
import * as Session from "#/Session.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import type * as TrajectoryFile from "#/TrajectoryFile.ts";

export interface SessionFile<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Session.SessionPartMetas>, E, R>;
}

export type UnknownSessionFile<E = never, R = never> = SessionFile<ExtensionKits.Empty, E, R>;

export const make = <Extkits extends ExtensionKits.Any, E = never, R = never>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<Session.SessionPartMetas>, E, R>;
}): SessionFile<Extkits, E, R> => makeFile(file);

// Retypes only: nothing is decoded, so a payload keeps whatever the writer produced.
// Declarations in `extkits` win over `self`'s on a shared tag.
export const withKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
  ) => SessionFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    extkits: Kits,
  ): SessionFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    _extkits: Kits,
  ): SessionFile<ExtensionKits.Merge<[Extkits, Kits]>, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

export const castKits: {
  <Kits extends ExtensionKits.Any>(
    extkits: Kits,
  ): <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
  ) => SessionFile<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    extkits: Kits,
  ): SessionFile<Kits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, Kits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    _extkits: Kits,
  ): SessionFile<Kits, E, R> =>
    // SAFETY: retyping only, so the parts keep whatever the writer produced.
    self as any,
);

const isSessionPart = <Extkits extends ExtensionKits.Any>(
  part: Trajectory.TrajectoryPart<Extkits>,
): part is Session.SessionParts<Extkits> => !Predicate.isTagged(part, "Session");

const isSessionPartMeta = (meta: Trajectory.TrajectoryPartMeta): meta is Session.SessionPartMetas =>
  !Predicate.isTagged(meta, "Session");

const fromSelection = <Extkits extends ExtensionKits.Any, E, E2, R>(
  self: Pick<TrajectoryFile.TrajectoryFile<Extkits, E, R>, "at" | "atRange">,
  selection: Effect.Effect<ReadonlyArray<readonly [number, Session.SessionPartMetas]>, E2, R>,
): SessionFile<Extkits, E | E2, R> => {
  const getSelection = selection.pipe(Effect.cached, Effect.runSync);

  return make({
    length: getSelection.pipe(Effect.map((items) => items.length)),
    at: (index) =>
      getSelection.pipe(
        Effect.flatMap((items) => {
          const sourceIndex = items[index]?.[0];

          return sourceIndex === undefined
            ? Effect.succeedNone
            : self.at(sourceIndex).pipe(Effect.map(Option.filter(isSessionPart)));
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
                for (const part of yield* self.atRange(rangeStart, rangeEnd)) {
                  if (isSessionPart(part)) parts.push(part);
                }

                rangeStart = sourceIndex;
                rangeEnd = sourceIndex + 1;
              }
            }

            for (const part of yield* self.atRange(rangeStart, rangeEnd)) {
              if (isSessionPart(part)) parts.push(part);
            }

            return parts;
          }),
        ),
      ),
    metas: getSelection.pipe(Effect.map((items) => items.map(([, meta]) => meta))),
  });
};

export const fromIndexes: {
  <Extkits extends ExtensionKits.Any>(
    indexes: ReadonlyArray<number>,
  ): <E, R, Kits extends Extkits = Extkits>(
    self: TrajectoryFile.TrajectoryFile<Kits, E, R>,
  ) => SessionFile<Kits, E | TrajectoryError, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
    indexes: ReadonlyArray<number>,
  ): SessionFile<Extkits, E | TrajectoryError, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
    indexes: ReadonlyArray<number>,
  ): SessionFile<Extkits, E | TrajectoryError, R> =>
    fromSelection(
      self,
      self.metas.pipe(
        Effect.map((metas) =>
          indexes.flatMap((index): ReadonlyArray<readonly [number, Session.SessionPartMetas]> => {
            const meta = metas[index];

            return meta !== undefined && isSessionPartMeta(meta) ? [[index, meta]] : [];
          }),
        ),
      ),
    ),
);

export const filterByMeta: {
  <Extkits extends ExtensionKits.Any>(
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): <E, R, Kits extends Extkits = Extkits>(
    self: SessionFile<Kits, E, R>,
  ) => SessionFile<Kits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: Session.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R> =>
    fromSelection(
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
  <Extkits extends ExtensionKits.Any>(
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E | TrajectoryError, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E | TrajectoryError, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: Session.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E | TrajectoryError, R> =>
    fromSelection(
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

export const asStream: {
  (options?: {
    readonly chunkSize?: number;
  }): <Extkits extends ExtensionKits.Any, E, R>(
    file: SessionFile<Extkits, E, R>,
  ) => Session.SessionStream<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E = never, R = never>(
    file: SessionFile<Extkits, E, R>,
    options?: { readonly chunkSize?: number },
  ): Session.SessionStream<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E = never, R = never>(
    file: SessionFile<Extkits, E, R>,
    { chunkSize = 64 }: { readonly chunkSize?: number } = {},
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
    }).pipe(Stream.unwrap),
);

export const cache: {
  (options?: {
    readonly capacity?: number;
  }): <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
  ) => SessionFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    options?: { readonly capacity?: number },
  ): SessionFile<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    { capacity }: { readonly capacity?: number } = {},
  ): SessionFile<Extkits, E, R> => internal.make(self, capacity),
);
