import { Match } from "effect";

import type * as Tool from "#/Tool.ts";
import * as Toolkit from "#/Toolkit.ts";
import type * as Trajectory from "#/Trajectory.ts";

type Session = Trajectory.MainSession | Trajectory.SubSession | Trajectory.ResumeSession;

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

// A declaration continues a session with the toolkit it states, so a trajectory
// resolves a session as it reads or writes its parts: a main states a toolkit of
// its own, a fork starts from the toolkit the session it continues uses, and a
// resume amends that toolkit from its own position on.
export interface Toolkits {
  declare: (
    session: Session,
    patch: Toolkit.ToolkitRepresentationPatch | undefined,
    owners: (uuid: string) => ReadonlyArray<number>,
  ) => void;
  // A session the file states no tools for is one the reader states them for.
  tools: (sessionId: number) => Record<string, Tool.Any>;
}

export const make = (): Toolkits => {
  const representations = new Map<number, Toolkit.ToolkitRepresentation>();
  const tools = new Map<number, Record<string, Tool.Any>>();

  // A declaration amends the toolkit a session uses from that part on, so a
  // session the reader already resolved is built again.
  const amend = (
    sessionId: number,
    base: Toolkit.ToolkitRepresentation,
    patch: Toolkit.ToolkitRepresentationPatch | undefined,
  ): void => {
    representations.set(sessionId, applyPatch(base, patch ?? {}));
    tools.delete(sessionId);
  };

  return {
    declare: (session, patch, owners) =>
      Match.value(session).pipe(
        Match.tag("main", (session) => {
          amend(session.id, {}, patch);
        }),
        Match.tag("sub", (session) => {
          // A fork continues the session that owns the part it names, and a part
          // several sessions own continues the first of them.
          const [parent] = owners(session.fork);

          amend(session.id, parent === undefined ? {} : (representations.get(parent) ?? {}), patch);
        }),
        Match.tag("resume", (session) => {
          for (const owner of owners(session.resume)) {
            amend(owner, representations.get(owner) ?? {}, patch);
          }
        }),
        Match.exhaustive,
      ),
    tools: (sessionId) => {
      const cached = tools.get(sessionId);

      if (cached !== undefined) return cached;

      const built = Toolkit.fromRepresentation(representations.get(sessionId) ?? {});

      tools.set(sessionId, built);

      return built;
    },
  };
};
