import { Formatter, Schema } from "effect";

import { Cause, Outcome, SystemErrorTag } from "#/internal/remoteError.ts";
import { ExitStatus } from "#/ProcessTypes.ts";

export class RemoteChildProcessBadArgument extends Schema.TaggedError<
  RemoteChildProcessBadArgument,
  { readonly brand: unique symbol }
>()("RemoteChildProcessBadArgument", {
  module: Schema.String,
  method: Schema.String,
  description: Schema.optional(Schema.String),
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `${this.module}.${this.method}${this.description ? `: ${this.description}` : ""}`;
  }
}

export class RemoteChildProcessSystemError extends Schema.TaggedError<
  RemoteChildProcessSystemError,
  { readonly brand: unique symbol }
>()("RemoteChildProcessSystemError", {
  tag: SystemErrorTag,
  module: Schema.String,
  method: Schema.String,
  description: Schema.optional(Schema.String),
  syscall: Schema.optional(Schema.String),
  pathOrDescriptor: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `${this.tag}: ${this.module}.${this.method}${
      this.pathOrDescriptor !== undefined ? ` (${this.pathOrDescriptor})` : ""
    }${this.description ? `: ${this.description}` : ""}`;
  }
}

const Signal = ExitStatus.cases.Signaled.fields.signal;

export class RemoteChildProcessSignaled extends Schema.TaggedError<
  RemoteChildProcessSignaled,
  { readonly brand: unique symbol }
>()("RemoteChildProcessSignaled", {
  signal: Signal,
}) {
  override get message(): string {
    return `Process terminated by ${this.signal}`;
  }
}

export class RemoteChildProcessInvalidHandle extends Schema.TaggedError<
  RemoteChildProcessInvalidHandle,
  { readonly brand: unique symbol }
>()("RemoteChildProcessInvalidHandle", {
  method: Schema.String,
}) {
  override get message(): string {
    return `Invalid remote process handle for '${this.method}'`;
  }
}

export class RemoteChildProcessUnavailable extends Schema.TaggedError<
  RemoteChildProcessUnavailable,
  { readonly brand: unique symbol }
>()("RemoteChildProcessUnavailable", {
  method: Schema.String,
  outcome: Outcome,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Child process host unavailable for '${this.method}' (${this.outcome}): ${Formatter.format(this.cause)}`;
  }
}

export class RemoteChildProcessProtocolError extends Schema.TaggedError<
  RemoteChildProcessProtocolError,
  { readonly brand: unique symbol }
>()("RemoteChildProcessProtocolError", {
  method: Schema.String,
  outcome: Outcome,
  description: Schema.String,
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `Child process RPC protocol error in '${this.method}' (${this.outcome}): ${this.description}`;
  }
}

const reasons = [
  RemoteChildProcessBadArgument,
  RemoteChildProcessSystemError,
  RemoteChildProcessSignaled,
  RemoteChildProcessInvalidHandle,
  RemoteChildProcessUnavailable,
  RemoteChildProcessProtocolError,
] as const;

export const RemoteChildProcessSpawnerErrorReason = Schema.Union(reasons).annotate({
  identifier: "RemoteChildProcessSpawnerErrorReason",
});

export type RemoteChildProcessSpawnerErrorReason = typeof RemoteChildProcessSpawnerErrorReason.Type;

export class RemoteChildProcessSpawnerError extends Schema.TaggedError<
  RemoteChildProcessSpawnerError,
  { readonly brand: unique symbol }
>()("RemoteChildProcessSpawnerError", {
  reason: RemoteChildProcessSpawnerErrorReason,
}) {
  static readonly badArgument = (
    module: string,
    method: string,
    description?: string,
    cause?: unknown,
  ) =>
    new RemoteChildProcessSpawnerError({
      reason: new RemoteChildProcessBadArgument({ module, method, description, cause }),
    });

  static readonly systemError = (
    tag: SystemErrorTag,
    module: string,
    method: string,
    options?: {
      readonly description?: string | undefined;
      readonly syscall?: string | undefined;
      readonly pathOrDescriptor?: string | number | undefined;
      readonly cause?: unknown;
    },
  ) =>
    new RemoteChildProcessSpawnerError({
      reason: new RemoteChildProcessSystemError({ tag, module, method, ...options }),
    });

  static readonly signaled = (signal: typeof Signal.Type) =>
    new RemoteChildProcessSpawnerError({ reason: new RemoteChildProcessSignaled({ signal }) });

  static readonly invalidHandle = (method: string) =>
    new RemoteChildProcessSpawnerError({ reason: new RemoteChildProcessInvalidHandle({ method }) });

  static readonly unavailable = (method: string, outcome: Outcome, cause: unknown) =>
    new RemoteChildProcessSpawnerError({
      reason: new RemoteChildProcessUnavailable({ method, outcome, cause }),
    });

  static readonly protocolError = (
    method: string,
    outcome: Outcome,
    description: string,
    cause?: unknown,
  ) =>
    new RemoteChildProcessSpawnerError({
      reason: new RemoteChildProcessProtocolError({ method, outcome, description, cause }),
    });

  override get message(): string {
    return this.reason.message;
  }
}
