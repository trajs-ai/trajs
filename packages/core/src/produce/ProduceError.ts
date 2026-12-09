import { Data, Schema, SchemaIssue } from "effect";

export class ProduceEnded extends Data.TaggedError("ProduceEnded") {
  override get message(): string {
    return "The recording has ended";
  }
}

export class ProduceNotFound extends Data.TaggedError("ProduceNotFound")<{
  readonly uuid: string;
}> {
  override get message(): string {
    return `No part with uuid '${this.uuid}' is available at this point in the recording`;
  }
}

export class ProduceInvalidPart extends Data.TaggedError("ProduceInvalidPart")<{
  readonly cause: SchemaIssue.Issue | string;
}> {
  override get message(): string {
    return `Invalid trajectory part: ${SchemaIssue.isIssue(this.cause) ? new Schema.SchemaError(this.cause).message : this.cause}`;
  }
}

export class ProduceStreamConsumed extends Data.TaggedError("ProduceStreamConsumed") {
  override get message(): string {
    return "The recording stream already has a reader";
  }
}

export type ProduceErrorReason =
  | ProduceEnded
  | ProduceNotFound
  | ProduceInvalidPart
  | ProduceStreamConsumed;

export class ProduceError extends Data.TaggedError("ProduceError")<{
  readonly reason: ProduceErrorReason;
}> {
  static readonly ended = () => new ProduceError({ reason: new ProduceEnded() });

  static readonly notFound = (uuid: string) =>
    new ProduceError({ reason: new ProduceNotFound({ uuid }) });

  static readonly invalidPart = (cause: SchemaIssue.Issue | string) =>
    new ProduceError({ reason: new ProduceInvalidPart({ cause }) });

  static readonly streamConsumed = () => new ProduceError({ reason: new ProduceStreamConsumed() });

  override get message(): string {
    return this.reason.message;
  }
}
