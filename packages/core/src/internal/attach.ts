// A metric names the parts it measures; naming none measures every part the
// reader holds, which puts it on every session. Only a content part is
// measurable, so a name that points at a metric or a declaration measures
// nothing.
export const targetsOf = <Target>(
  attach: ReadonlyArray<string> | undefined,
  universe: ReadonlyArray<Target>,
  named: (uuids: ReadonlyArray<string>) => ReadonlyArray<Target>,
): ReadonlyArray<Target> => (attach === undefined ? universe : named(attach));
