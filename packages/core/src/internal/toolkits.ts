import { Effect, Match, Predicate } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as ToolExtensionKit from "#/ToolExtensionKit.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";
import type * as TrajectoryParts from "#/TrajectoryParts.ts";

const applyPatch = (
  source: ToolExtensionKit.ToolkitRepresentation,
  patch: ToolExtensionKit.ToolkitRepresentationPatch,
): ToolExtensionKit.ToolkitRepresentation => {
  const representation = { ...source };

  for (const [tag, ext] of Object.entries(patch)) {
    if (ext === null) delete representation[tag];
    else representation[tag] = ext;
  }

  return representation;
};

export interface Toolkits {
  resolve: <Extkits extends ExtensionKits.Any>(
    part: TrajectoryParts.TrajectoryParts<Extkits>,
  ) => Effect.Effect<void, TrajectoryError>;
  kits: (sessionId: number) => ToolExtensionKit.Any;
}

export const make = (): Toolkits => {
  const representations = new Map<number, ToolExtensionKit.ToolkitRepresentation>();
  const cache = new Map<number, ToolExtensionKit.Any>();
  const content = new Map<string, ToolExtensionKit.ToolkitRepresentation>();

  return {
    resolve: <Extkits extends ExtensionKits.Any>(part: TrajectoryParts.TrajectoryParts<Extkits>) =>
      Effect.suspend(() => {
        if (Predicate.isTagged(part, "Metric")) return Effect.void;

        if (!Predicate.isTagged(part, "Session")) {
          content.set(part.uuid, representations.get(part.sessionId) ?? {});

          return Effect.void;
        }

        const { session, toolkitPatch } = part;

        const amend = (base: ToolExtensionKit.ToolkitRepresentation | undefined, fork?: string) => {
          if (base === undefined)
            return Effect.fail(TrajectoryError.sessionNotDeclared(session.id, fork));

          representations.set(session.id, applyPatch(base, toolkitPatch ?? {}));
          cache.delete(session.id);

          return Effect.void;
        };

        return Match.value(session).pipe(
          Match.tag("main", () => amend({})),
          Match.tag("sub", ({ fork }) => amend(content.get(fork), fork)),
          Match.tag("resume", ({ id }) => amend(representations.get(id))),
          Match.exhaustive,
        );
      }),
    kits: (sessionId) => {
      const cached = cache.get(sessionId);

      if (cached !== undefined) return cached;

      const built = ToolExtensionKit.fromRepresentation(representations.get(sessionId) ?? {});

      cache.set(sessionId, built);

      return built;
    },
  };
};
