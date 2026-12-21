import { Effect, Iterable, Option, Predicate, Stream } from "effect";
import { dual } from "effect/Function";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as internal from "#/internal/cache.ts";
import { type AnyFile, isFile, make as makeFile } from "#/internal/file.ts";
import * as SessionParts from "#/SessionParts.ts";
import * as SessionStream from "#/SessionStream.ts";
import type * as TrajectoryFile from "#/TrajectoryFile.ts";
import * as TrajectoryParts from "#/TrajectoryParts.ts";

export interface SessionFile<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<SessionParts.SessionParts<Extkits>>, E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<SessionParts.SessionParts<Extkits>>, E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<SessionParts.SessionPartMetas>, E, R>;
}

export type UnknownSessionFile<E = never, R = never> = SessionFile<ExtensionKits.Empty, E, R>;

export const make = <Extkits extends ExtensionKits.Any, E = never, R = never>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<SessionParts.SessionParts<Extkits>>, E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<SessionParts.SessionParts<Extkits>>, E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<SessionParts.SessionPartMetas>, E, R>;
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
  part: TrajectoryParts.TrajectoryParts<Extkits>,
): part is SessionParts.SessionParts<Extkits> => !Predicate.isTagged(part, "Session");

const isSessionPartMeta = (
  meta: TrajectoryParts.TrajectoryPartMeta,
): meta is SessionParts.SessionPartMetas => !Predicate.isTagged(meta, "Session");

const fromSelection = <Extkits extends ExtensionKits.Any, E, E2, R>(
  self: Pick<TrajectoryFile.TrajectoryFile<Extkits, E, R>, "at" | "atRange">,
  selection: Effect.Effect<ReadonlyArray<readonly [number, SessionParts.SessionPartMetas]>, E2, R>,
): SessionFile<Extkits, E | E2, R> =>
  internal.make({
    selection,
    at: (index) => self.at(index).pipe(Effect.map(Option.filter(isSessionPart))),
    atRange: (start, end) =>
      self.atRange(start, end).pipe(Effect.map(Iterable.filter(isSessionPart))),
  });

export const fromIndexes: {
  <Extkits extends ExtensionKits.Any>(
    indexes: ReadonlyArray<number>,
  ): <E, R>(self: TrajectoryFile.TrajectoryFile<Extkits, E, R>) => SessionFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
    indexes: ReadonlyArray<number>,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: TrajectoryFile.TrajectoryFile<Extkits, E, R>,
    indexes: ReadonlyArray<number>,
  ): SessionFile<Extkits, E, R> =>
    fromSelection(
      self,
      self.metas.pipe(
        Effect.map((metas) =>
          indexes.flatMap(
            (index): ReadonlyArray<readonly [number, SessionParts.SessionPartMetas]> => {
              const meta = metas[index];

              return meta !== undefined && isSessionPartMeta(meta) ? [[index, meta]] : [];
            },
          ),
        ),
      ),
    ),
);

export const filterByMeta: {
  <Extkits extends ExtensionKits.Any>(
    predicate: (meta: SessionParts.SessionPartMetas) => boolean,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: SessionParts.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (meta: SessionParts.SessionPartMetas) => boolean,
  ): SessionFile<Extkits, E, R> =>
    fromSelection(
      self,
      self.metas.pipe(
        Effect.map((metas) => {
          const selected: Array<readonly [number, SessionParts.SessionPartMetas]> = [];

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
    predicate: (part: SessionParts.SessionParts<Extkits>) => boolean,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: SessionParts.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    predicate: (part: SessionParts.SessionParts<Extkits>) => boolean,
  ): SessionFile<Extkits, E, R> =>
    fromSelection(
      self,
      Effect.gen(function* () {
        const length = yield* self.length;
        const metas = yield* self.metas;
        const selected: Array<readonly [number, SessionParts.SessionPartMetas]> = [];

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

export const concat: {
  <Extkits extends ExtensionKits.Any>(
    parts: ReadonlyArray<SessionParts.SessionParts<Extkits>>,
  ): <E, R>(self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    parts: ReadonlyArray<SessionParts.SessionParts<Extkits>>,
  ): SessionFile<Extkits, E, R>;
} = dual(
  2,
  <Extkits extends ExtensionKits.Any, E, R>(
    self: SessionFile<Extkits, E, R>,
    parts: ReadonlyArray<SessionParts.SessionParts<Extkits>>,
  ): SessionFile<Extkits, E, R> =>
    make({
      length: self.length.pipe(Effect.map((length) => length + parts.length)),
      changes: self.changes.pipe(Stream.map((length) => length + parts.length)),
      at: (index) =>
        Effect.gen(function* () {
          const length = yield* self.length;

          if (index < length) return yield* self.at(index);

          return Option.fromNullishOr(parts[index - length]);
        }),
      atRange: (start, end) =>
        Effect.gen(function* () {
          const length = yield* self.length;
          const from = Math.max(0, Math.trunc(start));
          const until = Math.min(length + parts.length, Math.trunc(end));

          if (!(from < until)) return [];

          const head = from < length ? yield* self.atRange(from, Math.min(until, length)) : [];

          const tail =
            until > length ? parts.slice(Math.max(0, from - length), until - length) : [];

          return [...head, ...tail];
        }),
      metas: self.metas.pipe(Effect.map((metas) => [...metas, ...parts.map(SessionParts.toMeta)])),
    }),
);

export const asStream: {
  (options?: {
    readonly chunkSize?: number;
  }): <Extkits extends ExtensionKits.Any, E, R>(
    file: SessionFile<Extkits, E, R>,
  ) => SessionStream.SessionStream<Extkits, E, R>;
  <Extkits extends ExtensionKits.Any, E = never, R = never>(
    file: SessionFile<Extkits, E, R>,
    options?: { readonly chunkSize?: number },
  ): SessionStream.SessionStream<Extkits, E, R>;
} = dual(
  (args) => isFile(args[0]),
  <Extkits extends ExtensionKits.Any, E = never, R = never>(
    file: SessionFile<Extkits, E, R>,
    { chunkSize = 64 }: { readonly chunkSize?: number } = {},
  ): SessionStream.SessionStream<Extkits, E, R> =>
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
