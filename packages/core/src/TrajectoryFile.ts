import { Effect, Option } from "effect";
import { dual } from "effect/Function";

import * as Extkits from "#/Extkits.ts";
import * as internal from "#/internal/cache.ts";
import * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export interface TrajectoryFile<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Option.Option<Trajectory.TrajectoryPart<Extkits>>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<Trajectory.TrajectoryArray<Extkits>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Trajectory.TrajectoryPartMeta>, E, R>;
}

export const map: {
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    f: (
      stream: Trajectory.TrajectoryStream<Extkits, E, R>,
    ) => Trajectory.TrajectoryStream<Extkits, E2, R2>,
  ): (self: TrajectoryFile<Extkits, E, R>) => TrajectoryFile<Extkits, E2, R2>;
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    self: TrajectoryFile<Extkits, E, R>,
    f: (
      stream: Trajectory.TrajectoryStream<Extkits, E, R>,
    ) => Trajectory.TrajectoryStream<Extkits, E2, R2>,
  ): TrajectoryFile<Extkits, E2, R2>;
} = dual(
  2,
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    _self: TrajectoryFile<Extkits, E, R>,
    _f: (
      stream: Trajectory.TrajectoryStream<Extkits, E, R>,
    ) => Trajectory.TrajectoryStream<Extkits, E2, R2>,
  ): TrajectoryFile<Extkits, E2, R2> => {
    throw new Error("Not implemented");
  },
);

export const toStream = <Extkits extends Extkits.Any, E = never, R = never>(
  _file: TrajectoryFile<Extkits, E, R>,
): Trajectory.TrajectoryStream<Extkits, E, R> => {
  throw new Error("Not implemented");
};

export const cache = <Extkits extends Extkits.Any, E, R>(
  self: TrajectoryFile<Extkits, E, R>,
  { capacity }: { readonly capacity?: number } = {},
): TrajectoryFile<Extkits, E, R> => internal.make(self, capacity);
