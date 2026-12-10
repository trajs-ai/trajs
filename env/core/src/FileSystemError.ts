import { Data, Formatter } from "effect";

import type { EntryType } from "#/FileSystemEnv.ts";

export class FileSystemNotFound extends Data.TaggedError("FileSystemNotFound")<{
  readonly path: string;
}> {
  override get message(): string {
    return `No such file or directory: '${this.path}'`;
  }
}

export class FileSystemAlreadyExists extends Data.TaggedError("FileSystemAlreadyExists")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Already exists: '${this.path}'`;
  }
}

// The path names the other kind of entry than the operation needs.
export class FileSystemTypeMismatch extends Data.TaggedError("FileSystemTypeMismatch")<{
  readonly path: string;
  readonly expected: EntryType;
}> {
  override get message(): string {
    return `Not a ${this.expected}: '${this.path}'`;
  }
}

export class FileSystemDirectoryNotEmpty extends Data.TaggedError("FileSystemDirectoryNotEmpty")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Directory is not empty: '${this.path}'`;
  }
}

export class FileSystemPermissionDenied extends Data.TaggedError("FileSystemPermissionDenied")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Permission denied: '${this.path}'`;
  }
}

export class FileSystemInvalidPath extends Data.TaggedError("FileSystemInvalidPath")<{
  readonly path: string;
}> {
  override get message(): string {
    return `Invalid path: '${this.path}'`;
  }
}

// The file system failed for a reason the abstraction does not name.
export class FileSystemFailed extends Data.TaggedError("FileSystemFailed")<{
  readonly path: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `File system failed on '${this.path}': ${Formatter.format(this.cause)}`;
  }
}

export type FileSystemErrorReason =
  | FileSystemNotFound
  | FileSystemAlreadyExists
  | FileSystemTypeMismatch
  | FileSystemDirectoryNotEmpty
  | FileSystemPermissionDenied
  | FileSystemInvalidPath
  | FileSystemFailed;

export class FileSystemError extends Data.TaggedError("FileSystemError")<{
  readonly reason: FileSystemErrorReason;
}> {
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

  static readonly failed = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemFailed({ path, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}
