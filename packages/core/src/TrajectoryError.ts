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

export class SessionNotDeclared extends Data.TaggedError("SessionNotDeclared")<{
  readonly sessionId: number;
  readonly fork?: string;
}> {
  override get message(): string {
    return this.fork === undefined
      ? `No part of the trajectory declares session '${this.sessionId}'`
      : `Cannot declare session '${this.sessionId}': fork '${this.fork}' must name an earlier Response or Event`;
  }
}

export class TrajectoryError extends Data.TaggedError("TrajectoryError")<{
  reason: TrajectoryErrorReason;
}> {
  static readonly promptPatch = (error: Prompt.PatchError) =>
    new TrajectoryError({ reason: new PromptPatchFailed({ error }) });

  static readonly sessionNotDeclared = (sessionId: number, fork?: string) =>
    new TrajectoryError({ reason: new SessionNotDeclared({ sessionId, fork }) });

  override get message(): string {
    return this.reason.message;
  }
}
