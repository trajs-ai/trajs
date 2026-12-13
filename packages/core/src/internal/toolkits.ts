import { Effect, Match, Predicate } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import type * as Tool from "#/Tool.ts";
import * as Toolkit from "#/Toolkit.ts";
import type * as Trajectory from "#/Trajectory.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

const applyPatch = (
  source: Toolkit.ToolkitRepresentation,
  patch: Toolkit.ToolkitRepresentationPatch,
): Toolkit.ToolkitRepresentation => {
  const representation = { ...source };

  for (const [name, tool] of Object.entries(patch)) {
    if (tool === null) delete representation[name];
    else representation[name] = tool;
  }

  return representation;
};

export interface Toolkits {
  resolve: (
    part: Trajectory.TrajectoryPart<ExtensionKits.Any>,
  ) => Effect.Effect<void, TrajectoryError>;
  // A session the file states no tools for is one the reader states them for.
  tools: (sessionId: number) => Record<string, Tool.Any>;
}

export const make = (): Toolkits => {
  const representations = new Map<number, Toolkit.ToolkitRepresentation>();
  const tools = new Map<number, Record<string, Tool.Any>>();
  // A fork may name content written before a later resume changed the session's toolkit.
  const content = new Map<string, Toolkit.ToolkitRepresentation>();

  return {
    resolve: (part) =>
      Effect.suspend(() => {
        if (Predicate.isTagged(part, "Metric")) return Effect.void;

        if (!Predicate.isTagged(part, "Session")) {
          content.set(part.uuid, representations.get(part.sessionId) ?? {});

          return Effect.void;
        }

        const { session, toolkitPatch } = part;

        const amend = (base: Toolkit.ToolkitRepresentation | undefined, fork?: string) => {
          if (base === undefined)
            return Effect.fail(TrajectoryError.sessionNotDeclared(session.id, fork));

          representations.set(session.id, applyPatch(base, toolkitPatch ?? {}));
          tools.delete(session.id);

          return Effect.void;
        };

        return Match.value(session).pipe(
          Match.tag("main", () => amend({})),
          Match.tag("sub", ({ fork }) => amend(content.get(fork), fork)),
          Match.tag("resume", ({ id }) => amend(representations.get(id))),
          Match.exhaustive,
        );
      }),
    tools: (sessionId) => {
      const cached = tools.get(sessionId);

      if (cached !== undefined) return cached;

      const built = Toolkit.fromRepresentation(representations.get(sessionId) ?? {});

      tools.set(sessionId, built);

      return built;
    },
  };
};
