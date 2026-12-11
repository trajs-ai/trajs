import { Array as Arr, Effect, Option, Predicate, Result, Stream } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as MetricExtensionKit from "#/MetricExtensionKit.ts";
import type * as Session from "#/Session.ts";
import * as SessionFile from "#/SessionFile.ts";
import type { TrajectoryError } from "#/TrajectoryError.ts";

// A metric names in `attach` the uuids of the parts it measures, so the view
// turns that relation around and gives each part the metrics taken from it.
// The metric parts themselves drop out, since their data now sits on the parts
// they measure.
export type AttachedSessionParts<Extkits extends ExtensionKits.Any> = Exclude<
  Session.SessionParts<Extkits>,
  Session.MetricPart<Extkits["metricExtensionKit"]>
> &
  Readonly<{
    metrics: ReadonlyArray<MetricExtensionKit.Metrics<Extkits["metricExtensionKit"]>>;
  }>;

export type AttachedSessionStream<
  Extkits extends ExtensionKits.Any,
  E = never,
  R = never,
> = Stream.Stream<AttachedSessionParts<Extkits>, TrajectoryError | E, R>;

// The file indexes of the metrics that measure each uuid.
const indexesByUuid = (
  metas: ReadonlyArray<Session.SessionPartMetas>,
): ReadonlyMap<string, ReadonlyArray<number>> => {
  const indexes = new Map<string, Array<number>>();

  for (let index = 0; index < metas.length; index++) {
    const meta = metas[index];

    if (meta === undefined || !Predicate.isTagged(meta, "Metric")) continue;

    for (const uuid of meta.attach ?? []) {
      const measured = indexes.get(uuid);

      if (measured === undefined) indexes.set(uuid, [index]);
      else measured.push(index);
    }
  }

  return indexes;
};

const metricAt = <Extkits extends ExtensionKits.Any, E, R>(
  file: SessionFile.SessionFile<Extkits, E, R>,
  index: number,
): Effect.Effect<
  Option.Option<MetricExtensionKit.Metrics<Extkits["metricExtensionKit"]>>,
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
    const indexes = indexesByUuid(yield* file.metas);

    const attach = (
      part: Session.SessionParts<Extkits>,
    ): Effect.Effect<
      Result.Result<
        AttachedSessionParts<Extkits>,
        Session.MetricPart<Extkits["metricExtensionKit"]>
      >,
      TrajectoryError | E,
      R
    > => {
      if (Predicate.isTagged(part, "Metric")) return Effect.succeed(Result.fail(part));

      return Effect.forEach(indexes.get(part.uuid) ?? [], (index) => metricAt(file, index)).pipe(
        Effect.map((metrics) => Result.succeed({ ...part, metrics: Arr.getSomes(metrics) })),
      );
    };

    return SessionFile.asStream(file).pipe(Stream.filterMapEffect(attach));
  }).pipe(Stream.unwrap);
