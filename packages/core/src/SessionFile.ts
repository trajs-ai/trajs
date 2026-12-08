import { Effect, Option, Stream } from "effect";
import { dual } from "effect/Function";

import * as Extkits from "#/Extkits.ts";
import * as Session from "#/Session.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

export interface SessionFile<Extkits extends Extkits.Any, E = never, R = never> {
  readonly length: Effect.Effect<number, E, R>;

  readonly at: (
    index: number,
  ) => Effect.Effect<Session.SessionParts<Extkits>, TrajectoryError | E, R>;

  readonly atRange: (
    start: number,
    end: number,
  ) => Effect.Effect<ReadonlyArray<Session.SessionParts<Extkits>>, TrajectoryError | E, R>;

  readonly metas: Effect.Effect<ReadonlyArray<Session.SessionPartMetas>, E, R>;
}

export const map: {
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    f: (stream: Session.SessionStream<Extkits, E, R>) => Session.SessionStream<Extkits, E2, R2>,
  ): (self: SessionFile<Extkits, E, R>) => SessionFile<Extkits, E2, R2>;
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    self: SessionFile<Extkits, E, R>,
    f: (stream: Session.SessionStream<Extkits, E, R>) => Session.SessionStream<Extkits, E2, R2>,
  ): SessionFile<Extkits, E2, R2>;
} = dual(
  2,
  <Extkits extends Extkits.Any, E, R, E2, R2>(
    _self: SessionFile<Extkits, E, R>,
    _f: (stream: Session.SessionStream<Extkits, E, R>) => Session.SessionStream<Extkits, E2, R2>,
  ): SessionFile<Extkits, E2, R2> => {
    throw new Error("Not implemented");
  },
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
