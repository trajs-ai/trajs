import { Data } from "effect";

import type * as Prompt from "#/Prompt.ts";

export class PromptPatchFailed extends Data.TaggedError("PromptPatchFailed")<{
  readonly error: Prompt.PatchError;
}> {
  override get message(): string {
    return this.error.message;
  }
}

export type TrajectoryErrorReason = PromptPatchFailed | SessionNotDeclared | SessionAlreadyDeclared;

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

export class SessionAlreadyDeclared extends Data.TaggedError("SessionAlreadyDeclared")<{
  readonly sessionId: number;
}> {
  override get message(): string {
    return `Session '${this.sessionId}' is already declared`;
  }
}

export class TrajectoryError extends Data.TaggedError("TrajectoryError")<{
  reason: TrajectoryErrorReason;
}> {
  static readonly promptPatch = (error: Prompt.PatchError) =>
    new TrajectoryError({ reason: new PromptPatchFailed({ error }) });

  static readonly sessionNotDeclared = (sessionId: number, fork?: string) =>
    new TrajectoryError({ reason: new SessionNotDeclared({ sessionId, fork }) });

  static readonly sessionAlreadyDeclared = (sessionId: number) =>
    new TrajectoryError({ reason: new SessionAlreadyDeclared({ sessionId }) });

  override get message(): string {
    return this.reason.message;
  }
}
