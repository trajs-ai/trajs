import { Array as Arr, Effect, Option, Predicate, Result, Stream } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as Attach from "#/internal/attach.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

// A metric names in `attach` the parts it measures, so the view turns that
// relation around and gives each part the metrics taken from it. A metric that
// names none of them stays where it was recorded, so every metric stays visible
// exactly once: on the parts it names, or at its own position.
export type AttachedSessionParts<Extkits extends ExtensionKits.Any> =
  Session.SessionParts<Extkits> &
    Readonly<{
      metrics: ReadonlyArray<MetricExtensionKit.Metrics<Extkits["metric"]>>;
    }>;

export type AttachedSessionStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> = Stream.Stream<AttachedSessionParts<Extkits>, TrajectoryError | E, R>;

// An explicit attachment reaches the parts it names, so a metric that names none
// of them moves nowhere.
const attachmentOf = (metas: ReadonlyArray<Session.SessionPartMetas>) => {
  const held = new Set<string>();

  for (const meta of metas) {
    if (meta !== undefined && Attach.isContent(meta)) held.add(meta.uuid);
  }

  const indexes = new Map<string, Array<number>>();
  const moved = new Set<string>();

  for (let index = 0; index < metas.length; index++) {
    const meta = metas[index];

    if (meta === undefined || !Predicate.isTagged(meta, "Metric") || meta.attach === undefined)
      continue;

    for (const uuid of meta.attach) {
      if (!held.has(uuid)) continue;

      // A metric that reaches a part hands its data over, so the part carries it
      // and the metric keeps no place of its own.
      moved.add(meta.uuid);

      const measured = indexes.get(uuid);

      if (measured === undefined) indexes.set(uuid, [index]);
      else measured.push(index);
    }
  }

  return { indexes, moved };
};

const metricAt = <Extkits extends ExtensionKits.Any, E, R>(
  file: SessionFile.SessionFile<Extkits, E, R>,
  index: number,
): Effect.Effect<
  Option.Option<MetricExtensionKit.Metrics<Extkits["metric"]>>,
  TrajectoryError | E,
  R
> =>
  file
    .at(index)
    .pipe(
      Effect.map(
        Option.flatMap((part) =>
          Predicate.isTagged(part, "Metric") ? Option.some(part.metric) : Option.none(),
        ),
      ),
    );

export const makeAttached = <Extkits extends ExtensionKits.Any, E = never, R = never>(
  file: SessionFile.SessionFile<Extkits, E, R>,
): AttachedSessionStream<Extkits, E, R> =>
  Effect.gen(function* () {
    const { indexes, moved } = attachmentOf(yield* file.metas);

    const attach = (
      part: Session.SessionParts<Extkits>,
    ): Effect.Effect<
      Result.Result<AttachedSessionParts<Extkits>, void>,
      TrajectoryError | E,
      R
    > => {
      if (!Attach.isContent(part))
        return Effect.succeed(
          moved.has(part.uuid) ? Result.failVoid : Result.succeed({ ...part, metrics: [] }),
        );

      return Effect.forEach(indexes.get(part.uuid) ?? [], (index) => metricAt(file, index)).pipe(
        Effect.map((metrics) => Result.succeed({ ...part, metrics: Arr.getSomes(metrics) })),
      );
    };

    return SessionFile.asStream(file).pipe(Stream.filterMapEffect(attach));
  }).pipe(Stream.unwrap);
