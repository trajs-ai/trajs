import { Data } from "effect";

export class ProduceEnded extends Data.TaggedError("ProduceEnded") {
  override get message(): string {
    return "The produce has ended";
  }
}

export class ProduceNotFound extends Data.TaggedError("ProduceNotFound")<{
  readonly uuid: string;
}> {
  override get message(): string {
    return `No part with uuid '${this.uuid}' is in the produce`;
  }
}

export type ProduceErrorReason = ProduceEnded | ProduceNotFound;

export class ProduceError extends Data.TaggedError("ProduceError")<{
  readonly reason: ProduceErrorReason;
}> {
  static readonly ended = () => new ProduceError({ reason: new ProduceEnded() });

  static readonly notFound = (uuid: string) =>
    new ProduceError({ reason: new ProduceNotFound({ uuid }) });

  override get message(): string {
    return this.reason.message;
  }
}
