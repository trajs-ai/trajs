import { Effect, Option, Predicate, Stream } from "effect";

import type { TrajectoryError } from "#/TrajectoryError.ts";

// The brand tells `dual` a file from the optional options argument.
export const FileTypeId = "~trajs/file" as const;

export interface AnyFile {
  readonly [FileTypeId]: typeof FileTypeId;
}

export interface PartsFile<Part, Meta, E, R> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  // A part keeps the position it was written at, so the length states what the
  // file holds: `changes` states that length now, then every later one.
  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Part>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}

// The brand belongs here, so a module that states a file never names it.
export const make = <Part, Meta, E, R>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Part>, TrajectoryError | E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}): PartsFile<Part, Meta, E, R> => ({
  [FileTypeId]: FileTypeId,
  length: file.length,
  // A file over parts a reader holds appends nothing, so it states the length it
  // holds once.
  changes: file.changes ?? Stream.fromEffect(file.length),
  at: file.at,
  atRange: file.atRange ?? rangeByPosition(file.length, file.at),
  metas: file.metas,
});

// A reader that states no range reads the positions the file holds, so the range
// clamps to them the way a source-backed file does.
const rangeByPosition =
  <Part, E, R>(
    length: Effect.Effect<number, E, R>,
    at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>,
  ) =>
  (start: number, end: number): Effect.Effect<ReadonlyArray<Part>, TrajectoryError | E, R> =>
    Effect.gen(function* () {
      const total = yield* length;
      const from = Math.max(0, Math.trunc(start));
      const until = Math.min(total, Math.trunc(end));
      const parts: Array<Part> = [];

      if (!(from < until)) return parts;

      for (let index = from; index < until; index++) {
        const part = yield* at(index);

        if (Option.isSome(part)) parts.push(part.value);
      }

      return parts;
    });

export const isFile = (value: unknown): value is AnyFile =>
  Predicate.hasProperty(value, FileTypeId);
