import { Effect, Option, Pipeable, Predicate, Stream } from "effect";

import type { TrajectoryError } from "#/TrajectoryError.ts";

export const FileTypeId = "~trajs/file" as const;

export interface AnyFile extends Pipeable.Pipeable {
  readonly [FileTypeId]: typeof FileTypeId;
}

export interface PartsFile<Part, Meta, E, R> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly changes: Stream.Stream<number, E, R>;

  readonly at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Part>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}

export const make = <Part, Meta, E, R>(file: {
  readonly length: Effect.Effect<number, E, R>;
  readonly changes?: Stream.Stream<number, E, R>;
  readonly at: (index: number) => Effect.Effect<Option.Option<Part>, TrajectoryError | E, R>;
  readonly atRange?: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Part>, TrajectoryError | E, R>;
  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}): PartsFile<Part, Meta, E, R> =>
  Object.assign(Object.create(Pipeable.Prototype), {
    [FileTypeId]: FileTypeId,
    length: file.length,
    changes: file.changes ?? Stream.fromEffect(file.length),
    at: file.at,
    atRange: file.atRange ?? rangeByPosition(file.length, file.at),
    metas: file.metas,
  });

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
