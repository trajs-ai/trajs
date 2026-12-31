import { Formatter, Schema } from "effect";

const SystemErrorTag = Schema.Literals([
  "AlreadyExists",
  "BadResource",
  "Busy",
  "DirectoryNotEmpty",
  "InvalidData",
  "NotFound",
  "PermissionDenied",
  "TimedOut",
  "UnexpectedEof",
  "Unknown",
  "WouldBlock",
  "WriteZero",
]);

type SystemErrorTag = typeof SystemErrorTag.Type;

// NotSent requires certainty that no part of the operation was sent.
const Outcome = Schema.Literals(["NotSent", "Unknown"]);

type Outcome = typeof Outcome.Type;

// Defect encodes undefined as null, so match undefined first.
const Cause = Schema.Union([Schema.Undefined, Schema.Defect()]);

export class RemoteFileSystemBadArgument extends Schema.TaggedError<
  RemoteFileSystemBadArgument,
  { readonly brand: unique symbol }
>()("RemoteFileSystemBadArgument", {
  module: Schema.String,
  method: Schema.String,
  description: Schema.optional(Schema.String),
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `${this.module}.${this.method}${this.description ? `: ${this.description}` : ""}`;
  }
}

export class RemoteFileSystemSystemError extends Schema.TaggedError<
  RemoteFileSystemSystemError,
  { readonly brand: unique symbol }
>()("RemoteFileSystemSystemError", {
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

class RemoteFileSystemInvalidHandle extends Schema.TaggedError<
  RemoteFileSystemInvalidHandle,
  { readonly brand: unique symbol }
>()("RemoteFileSystemInvalidHandle", {
  method: Schema.String,
  id: Schema.String,
}) {
  override get message(): string {
    return `Invalid remote file handle '${this.id}' for '${this.method}'`;
  }
}

export class RemoteFileSystemUnavailable extends Schema.TaggedError<
  RemoteFileSystemUnavailable,
  { readonly brand: unique symbol }
>()("RemoteFileSystemUnavailable", {
  method: Schema.String,
  outcome: Outcome,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `File system host unavailable for '${this.method}' (${this.outcome}): ${Formatter.format(this.cause)}`;
  }
}

export class RemoteFileSystemProtocolError extends Schema.TaggedError<
  RemoteFileSystemProtocolError,
  { readonly brand: unique symbol }
>()("RemoteFileSystemProtocolError", {
  method: Schema.String,
  outcome: Outcome,
  description: Schema.String,
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `File system RPC protocol error in '${this.method}' (${this.outcome}): ${this.description}`;
  }
}

export type RemoteFileSystemErrorReason =
  | RemoteFileSystemBadArgument
  | RemoteFileSystemSystemError
  | RemoteFileSystemInvalidHandle
  | RemoteFileSystemUnavailable
  | RemoteFileSystemProtocolError;

type RemoteFileSystemErrorReasonEncoded =
  | Readonly<{
      _tag: "RemoteFileSystemBadArgument";
      module: string;
      method: string;
      description?: string | undefined;
      cause?: Schema.Json | undefined;
    }>
  | Readonly<{
      _tag: "RemoteFileSystemSystemError";
      tag: SystemErrorTag;
      module: string;
      method: string;
      description?: string | undefined;
      syscall?: string | undefined;
      pathOrDescriptor?: string | number | undefined;
      cause?: Schema.Json | undefined;
    }>
  | Readonly<{ _tag: "RemoteFileSystemInvalidHandle"; method: string; id: string }>
  | Readonly<{
      _tag: "RemoteFileSystemUnavailable";
      method: string;
      outcome: Outcome;
      cause: Schema.Json;
    }>
  | Readonly<{
      _tag: "RemoteFileSystemProtocolError";
      method: string;
      outcome: Outcome;
      description: string;
      cause?: Schema.Json | undefined;
    }>;

const reasons = [
  RemoteFileSystemBadArgument,
  RemoteFileSystemSystemError,
  RemoteFileSystemInvalidHandle,
  RemoteFileSystemUnavailable,
  RemoteFileSystemProtocolError,
] as const;

export const RemoteFileSystemErrorReason: Schema.Union<typeof reasons> = Schema.Union(
  reasons,
).annotate({ identifier: "RemoteFileSystemErrorReason" }) satisfies Schema.Codec<
  RemoteFileSystemErrorReason,
  RemoteFileSystemErrorReasonEncoded
>;

export class RemoteFileSystemError extends Schema.TaggedError<
  RemoteFileSystemError,
  { readonly brand: unique symbol }
>()("RemoteFileSystemError", {
  reason: RemoteFileSystemErrorReason,
}) {
  static readonly badArgument = (
    module: string,
    method: string,
    description?: string,
    cause?: unknown,
  ) =>
    new RemoteFileSystemError({
      reason: new RemoteFileSystemBadArgument({ module, method, description, cause }),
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
    new RemoteFileSystemError({
      reason: new RemoteFileSystemSystemError({ tag, module, method, ...options }),
    });

  static readonly invalidHandle = (method: string, id: string) =>
    new RemoteFileSystemError({ reason: new RemoteFileSystemInvalidHandle({ method, id }) });

  static readonly unavailable = (method: string, outcome: Outcome, cause: unknown) =>
    new RemoteFileSystemError({ reason: new RemoteFileSystemUnavailable({ method, outcome, cause }) });

  static readonly protocolError = (
    method: string,
    outcome: Outcome,
    description: string,
    cause?: unknown,
  ) =>
    new RemoteFileSystemError({
      reason: new RemoteFileSystemProtocolError({ method, outcome, description, cause }),
    });

  override get message(): string {
    return this.reason.message;
  }
}
