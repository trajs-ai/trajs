import { Formatter, Schema } from "effect";

import { EntryType } from "#/FileSystemTypes.ts";

export class FileSystemNotFound extends Schema.TaggedError<
  FileSystemNotFound,
  { readonly brand: unique symbol }
>()("FileSystemNotFound", {
  path: Schema.String,
}) {
  override get message(): string {
    return `No such file or directory: '${this.path}'`;
  }
}

export class FileSystemAlreadyExists extends Schema.TaggedError<
  FileSystemAlreadyExists,
  { readonly brand: unique symbol }
>()("FileSystemAlreadyExists", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Already exists: '${this.path}'`;
  }
}

// The path names the other kind of entry than the operation needs.
export class FileSystemTypeMismatch extends Schema.TaggedError<
  FileSystemTypeMismatch,
  { readonly brand: unique symbol }
>()("FileSystemTypeMismatch", {
  path: Schema.String,
  expected: EntryType,
}) {
  override get message(): string {
    return `Not a ${this.expected}: '${this.path}'`;
  }
}

export class FileSystemDirectoryNotEmpty extends Schema.TaggedError<
  FileSystemDirectoryNotEmpty,
  { readonly brand: unique symbol }
>()("FileSystemDirectoryNotEmpty", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Directory is not empty: '${this.path}'`;
  }
}

export class FileSystemPermissionDenied extends Schema.TaggedError<
  FileSystemPermissionDenied,
  { readonly brand: unique symbol }
>()("FileSystemPermissionDenied", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Permission denied: '${this.path}'`;
  }
}

export class FileSystemInvalidPath extends Schema.TaggedError<
  FileSystemInvalidPath,
  { readonly brand: unique symbol }
>()("FileSystemInvalidPath", {
  path: Schema.String,
}) {
  override get message(): string {
    return `Invalid path: '${this.path}'`;
  }
}

// The host the file system lives on could not be reached.
export class FileSystemUnavailable extends Schema.TaggedError<
  FileSystemUnavailable,
  { readonly brand: unique symbol }
>()("FileSystemUnavailable", {
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `File system unavailable for '${this.path}': ${Formatter.format(this.cause)}`;
  }
}

// The file system failed for a reason the abstraction does not name.
export class FileSystemFailed extends Schema.TaggedError<
  FileSystemFailed,
  { readonly brand: unique symbol }
>()("FileSystemFailed", {
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `File system failed on '${this.path}': ${Formatter.format(this.cause)}`;
  }
}

export const FileSystemErrorReason = Schema.Union([
  FileSystemNotFound,
  FileSystemAlreadyExists,
  FileSystemTypeMismatch,
  FileSystemDirectoryNotEmpty,
  FileSystemPermissionDenied,
  FileSystemInvalidPath,
  FileSystemUnavailable,
  FileSystemFailed,
]);

export type FileSystemErrorReason = typeof FileSystemErrorReason.Type;

export class FileSystemError extends Schema.TaggedError<
  FileSystemError,
  { readonly brand: unique symbol }
>()("FileSystemError", {
  reason: FileSystemErrorReason,
}) {
  static readonly notFound = (path: string) =>
    new FileSystemError({ reason: new FileSystemNotFound({ path }) });

  static readonly alreadyExists = (path: string) =>
    new FileSystemError({ reason: new FileSystemAlreadyExists({ path }) });

  static readonly typeMismatch = (path: string, expected: EntryType) =>
    new FileSystemError({
      reason: new FileSystemTypeMismatch({ path, expected }),
    });

  static readonly directoryNotEmpty = (path: string) =>
    new FileSystemError({ reason: new FileSystemDirectoryNotEmpty({ path }) });

  static readonly permissionDenied = (path: string) =>
    new FileSystemError({ reason: new FileSystemPermissionDenied({ path }) });

  static readonly invalidPath = (path: string) =>
    new FileSystemError({ reason: new FileSystemInvalidPath({ path }) });

  static readonly unavailable = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemUnavailable({ path, cause }) });

  static readonly failed = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemFailed({ path, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}
