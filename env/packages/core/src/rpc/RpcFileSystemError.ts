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

export class RpcFileSystemBadArgument extends Schema.TaggedError<
  RpcFileSystemBadArgument,
  { readonly brand: unique symbol }
>()("RpcFileSystemBadArgument", {
  module: Schema.String,
  method: Schema.String,
  description: Schema.optional(Schema.String),
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `${this.module}.${this.method}${this.description ? `: ${this.description}` : ""}`;
  }
}

export class RpcFileSystemSystemError extends Schema.TaggedError<
  RpcFileSystemSystemError,
  { readonly brand: unique symbol }
>()("RpcFileSystemSystemError", {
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

class RpcFileSystemInvalidHandle extends Schema.TaggedError<
  RpcFileSystemInvalidHandle,
  { readonly brand: unique symbol }
>()("RpcFileSystemInvalidHandle", {
  method: Schema.String,
  id: Schema.String,
}) {
  override get message(): string {
    return `Invalid remote file handle '${this.id}' for '${this.method}'`;
  }
}

export class RpcFileSystemUnavailable extends Schema.TaggedError<
  RpcFileSystemUnavailable,
  { readonly brand: unique symbol }
>()("RpcFileSystemUnavailable", {
  method: Schema.String,
  outcome: Outcome,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `File system host unavailable for '${this.method}' (${this.outcome}): ${Formatter.format(this.cause)}`;
  }
}

export class RpcFileSystemProtocolError extends Schema.TaggedError<
  RpcFileSystemProtocolError,
  { readonly brand: unique symbol }
>()("RpcFileSystemProtocolError", {
  method: Schema.String,
  outcome: Outcome,
  description: Schema.String,
  cause: Schema.optionalKey(Cause),
}) {
  override get message(): string {
    return `File system RPC protocol error in '${this.method}' (${this.outcome}): ${this.description}`;
  }
}

export type RpcFileSystemErrorReason =
  | RpcFileSystemBadArgument
  | RpcFileSystemSystemError
  | RpcFileSystemInvalidHandle
  | RpcFileSystemUnavailable
  | RpcFileSystemProtocolError;

type RpcFileSystemErrorReasonEncoded =
  | Readonly<{
      _tag: "RpcFileSystemBadArgument";
      module: string;
      method: string;
      description?: string | undefined;
      cause?: Schema.Json | undefined;
    }>
  | Readonly<{
      _tag: "RpcFileSystemSystemError";
      tag: SystemErrorTag;
      module: string;
      method: string;
      description?: string | undefined;
      syscall?: string | undefined;
      pathOrDescriptor?: string | number | undefined;
      cause?: Schema.Json | undefined;
    }>
  | Readonly<{ _tag: "RpcFileSystemInvalidHandle"; method: string; id: string }>
  | Readonly<{
      _tag: "RpcFileSystemUnavailable";
      method: string;
      outcome: Outcome;
      cause: Schema.Json;
    }>
  | Readonly<{
      _tag: "RpcFileSystemProtocolError";
      method: string;
      outcome: Outcome;
      description: string;
      cause?: Schema.Json | undefined;
    }>;

const reasons = [
  RpcFileSystemBadArgument,
  RpcFileSystemSystemError,
  RpcFileSystemInvalidHandle,
  RpcFileSystemUnavailable,
  RpcFileSystemProtocolError,
] as const;

export const RpcFileSystemErrorReason: Schema.Union<typeof reasons> = Schema.Union(
  reasons,
).annotate({ identifier: "RpcFileSystemErrorReason" }) satisfies Schema.Codec<
  RpcFileSystemErrorReason,
  RpcFileSystemErrorReasonEncoded
>;

export class RpcFileSystemError extends Schema.TaggedError<
  RpcFileSystemError,
  { readonly brand: unique symbol }
>()("RpcFileSystemError", {
  reason: RpcFileSystemErrorReason,
}) {
  static readonly badArgument = (
    module: string,
    method: string,
    description?: string,
    cause?: unknown,
  ) =>
    new RpcFileSystemError({
      reason: new RpcFileSystemBadArgument({ module, method, description, cause }),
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
    new RpcFileSystemError({
      reason: new RpcFileSystemSystemError({ tag, module, method, ...options }),
    });

  static readonly invalidHandle = (method: string, id: string) =>
    new RpcFileSystemError({ reason: new RpcFileSystemInvalidHandle({ method, id }) });

  static readonly unavailable = (method: string, outcome: Outcome, cause: unknown) =>
    new RpcFileSystemError({ reason: new RpcFileSystemUnavailable({ method, outcome, cause }) });

  static readonly protocolError = (
    method: string,
    outcome: Outcome,
    description: string,
    cause?: unknown,
  ) =>
    new RpcFileSystemError({
      reason: new RpcFileSystemProtocolError({ method, outcome, description, cause }),
    });

  override get message(): string {
    return this.reason.message;
  }
}
