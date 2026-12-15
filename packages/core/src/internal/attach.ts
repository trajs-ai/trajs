import { Predicate } from "effect";

import type * as Metric from "#/Metric.ts";

export const isContent = Predicate.or(Predicate.isTagged("Event"), Predicate.isTagged("Response"));

export const firstMissing = (
  attach: Metric.MetricAttach["attach"],
  exists: (uuid: string) => boolean,
) => attach?.find((uuid) => !exists(uuid));

// An explicit attachment with no matching content measures nothing, not the whole trajectory.
export const targetsOf = <Target>(
  attach: Metric.MetricAttach["attach"],
  universe: Iterable<Target>,
  content: (uuid: string) => Target | undefined,
): Iterable<Target> => {
  if (attach === undefined) return universe;

  const targets = new Set<Target>();

  for (const uuid of attach) {
    const target = content(uuid);

    if (target !== undefined) targets.add(target);
  }

  return targets;
};
