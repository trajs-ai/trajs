import { Effect, Match } from "effect";

import type * as ExtensionKits from "#/ExtensionKits.ts";
import * as Prompt from "#/Prompt.ts";
import type * as Session from "#/Session.ts";
import { TrajectoryError } from "#/TrajectoryError.ts";

const applyPatch = (
  prompt: Prompt.Prompt,
  patch: Prompt.Patch,
): Effect.Effect<Prompt.Prompt, TrajectoryError> =>
  Effect.try({
    try: () => Prompt.applyPatch(prompt, patch),
    // SAFETY: `applyPatch` throws only `PatchError`, the error its signature states.
    catch: (error) => TrajectoryError.promptPatch(error as Prompt.PatchError),
  });

// A part advances the prompt a reader holds: a patch rewrites it, and a prompt
// appends after the rewrite, so both are replayed in that order.
export const advance = <Extkits extends ExtensionKits.Any>(
  prompt: Prompt.Prompt,
  part: Session.SessionParts<Extkits>,
): Effect.Effect<Prompt.Prompt, TrajectoryError> =>
  Match.value(part).pipe(
    Match.tag("Metric", () => Effect.succeed(prompt)),
    Match.tag("Response", (part) =>
      Effect.succeed(
        Prompt.fromMessages([
          ...prompt.content,
          ...Prompt.fromResponseParts([part.response]).content,
        ]),
      ),
    ),
    Match.tag("Event", (part) => {
      const { patch, prompt: input } = part.event;

      const rewritten = patch === undefined ? Effect.succeed(prompt) : applyPatch(prompt, patch);

      return input === undefined
        ? rewritten
        : rewritten.pipe(
            Effect.map((applied) => Prompt.fromMessages([...applied.content, ...input.content])),
          );
    }),
    Match.exhaustive,
  );
