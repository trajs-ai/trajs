import { Data, Schema, SchemaIssue } from "effect";

export class UnsupportedUpdate extends Data.TaggedError("UnsupportedUpdate")<{
  readonly sessionUpdate: string;
}> {
  override get message(): string {
    return `Session update '${this.sessionUpdate}' has no trajectory part`;
  }
}

export class UnsupportedPart extends Data.TaggedError("UnsupportedPart")<{
  readonly tag: string;
}> {
  override get message(): string {
    return `Trajectory part '${this.tag}' has no session update`;
  }
}

export class InvalidPayload extends Data.TaggedError("InvalidPayload")<{
  readonly cause: SchemaIssue.Issue | string;
}> {
  override get message(): string {
    return `Invalid payload: ${SchemaIssue.isIssue(this.cause) ? new Schema.SchemaError(this.cause).message : this.cause}`;
  }
}

export type AcpErrorReason = UnsupportedUpdate | UnsupportedPart | InvalidPayload;

export class AcpError extends Data.TaggedError("AcpError")<{
  readonly reason: AcpErrorReason;
}> {
  static readonly unsupportedUpdate = (sessionUpdate: string) =>
    new AcpError({ reason: new UnsupportedUpdate({ sessionUpdate }) });

  static readonly unsupportedPart = (tag: string) =>
    new AcpError({ reason: new UnsupportedPart({ tag }) });

  static readonly invalidPayload = (cause: SchemaIssue.Issue | string) =>
    new AcpError({ reason: new InvalidPayload({ cause }) });

  override get message(): string {
    return this.reason.message;
  }
}
