import { Predicate } from "effect";

import type * as MetricExtension from "#/MetricExtension.ts";

export const isContent = Predicate.or(Predicate.isTagged("Event"), Predicate.isTagged("Response"));

export const firstMissing = (
  attach: MetricExtension.MetricAttach["attach"],
  exists: (uuid: string) => boolean,
) => attach?.find((uuid) => !exists(uuid));

export const targetsOf = <Target>(
  attach: MetricExtension.MetricAttach["attach"],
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
