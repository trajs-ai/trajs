import { Data } from "effect";

import type * as Prompt from "#/Prompt.ts";

// A patch of the trajectory does not address the prompt the reader holds, so the
// history the event states cannot be reached.
export class PromptPatchFailed extends Data.TaggedError("PromptPatchFailed")<{
  readonly error: Prompt.PatchError;
}> {
  override get message(): string {
    return this.error.message;
  }
}

export type TrajectoryErrorReason = PromptPatchFailed;

export class TrajectoryError extends Data.TaggedError("TrajectoryError")<{
  reason: TrajectoryErrorReason;
}> {
  static readonly promptPatch = (error: Prompt.PatchError) =>
    new TrajectoryError({ reason: new PromptPatchFailed({ error }) });

  override get message(): string {
    return this.reason.message;
  }
}
