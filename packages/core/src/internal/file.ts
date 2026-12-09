import type { Effect, Option } from "effect";
import { Predicate } from "effect";

import type { TrajectoryError } from "#/TrajectoryError.ts";

// The brand tells `dual` a file from the optional options argument.
export const FileTypeId = "~trajs/file" as const;

export interface AnyFile {
  readonly [FileTypeId]: typeof FileTypeId;
}

export interface PartsFile<A, Meta, E, R> extends AnyFile {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (index: number) => Effect.Effect<Option.Option<A>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<A>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Meta>, E, R>;
}

export const isFile = (value: unknown): value is AnyFile =>
  Predicate.hasProperty(value, FileTypeId);
