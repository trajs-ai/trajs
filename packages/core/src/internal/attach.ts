// An explicit attachment with no matching content measures nothing, not the whole trajectory.
export const targetsOf = <Target>(
  attach: ReadonlyArray<string> | undefined,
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
