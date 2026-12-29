import { Formatter, Schema } from "effect";

export class ProcessNotFound extends Schema.TaggedError<
  ProcessNotFound,
  { readonly brand: unique symbol }
>()("ProcessNotFound", {
  program: Schema.String,
}) {
  override get message(): string {
    return `No such command: '${this.program}'`;
  }
}

export class ProcessPermissionDenied extends Schema.TaggedError<
  ProcessPermissionDenied,
  { readonly brand: unique symbol }
>()("ProcessPermissionDenied", {
  program: Schema.String,
}) {
  override get message(): string {
    return `Permission denied: '${this.program}'`;
  }
}

export class ProcessUnavailable extends Schema.TaggedError<
  ProcessUnavailable,
  { readonly brand: unique symbol }
>()("ProcessUnavailable", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Process host unavailable for '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export class ProcessFailed extends Schema.TaggedError<
  ProcessFailed,
  { readonly brand: unique symbol }
>()("ProcessFailed", {
  program: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Process failed on '${this.program}': ${Formatter.format(this.cause)}`;
  }
}

export const ProcessErrorReason = Schema.Union([
  ProcessNotFound,
  ProcessPermissionDenied,
  ProcessUnavailable,
  ProcessFailed,
]);

export type ProcessErrorReason = typeof ProcessErrorReason.Type;

export class ProcessError extends Schema.TaggedError<
  ProcessError,
  { readonly brand: unique symbol }
>()("ProcessError", {
  reason: ProcessErrorReason,
}) {
  static readonly notFound = (program: string) =>
    new ProcessError({ reason: new ProcessNotFound({ program }) });

  static readonly permissionDenied = (program: string) =>
    new ProcessError({ reason: new ProcessPermissionDenied({ program }) });

  static readonly unavailable = (program: string, cause: unknown) =>
    new ProcessError({ reason: new ProcessUnavailable({ program, cause }) });

  static readonly failed = (program: string, cause: unknown) =>
    new ProcessError({ reason: new ProcessFailed({ program, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}
