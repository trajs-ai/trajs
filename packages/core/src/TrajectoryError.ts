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

export type TrajectoryErrorReason = PromptPatchFailed | SessionNotDeclared;

// A part states a session the trajectory does not declare, so the reader has no
// session stream to place it in.
export class SessionNotDeclared extends Data.TaggedError("SessionNotDeclared")<{
  readonly sessionId: number;
}> {
  override get message(): string {
    return `No part of the trajectory declares session '${this.sessionId}'`;
  }
}

export class TrajectoryError extends Data.TaggedError("TrajectoryError")<{
  reason: TrajectoryErrorReason;
}> {
  static readonly promptPatch = (error: Prompt.PatchError) =>
    new TrajectoryError({ reason: new PromptPatchFailed({ error }) });

  static readonly sessionNotDeclared = (sessionId: number) =>
    new TrajectoryError({ reason: new SessionNotDeclared({ sessionId }) });

  override get message(): string {
    return this.reason.message;
  }
}
