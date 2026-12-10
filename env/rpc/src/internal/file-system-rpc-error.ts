import { FileSystemError } from "@trajs/env/FileSystemError";
import { Match, Schema } from "effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";

class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "FileSystemNotFound",
  {
    path: Schema.String,
  },
) {}

class AlreadyExists extends Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()(
  "FileSystemAlreadyExists",
  {
    path: Schema.String,
  },
) {}

class TypeMismatch extends Schema.TaggedError<TypeMismatch, { readonly brand: unique symbol }>()(
  "FileSystemTypeMismatch",
  {
    path: Schema.String,
    expected: Schema.Literals(["file", "directory"]),
  },
) {}

class DirectoryNotEmpty extends Schema.TaggedError<
  DirectoryNotEmpty,
  { readonly brand: unique symbol }
>()("FileSystemDirectoryNotEmpty", { path: Schema.String }) {}

class PermissionDenied extends Schema.TaggedError<
  PermissionDenied,
  { readonly brand: unique symbol }
>()("FileSystemPermissionDenied", { path: Schema.String }) {}

class InvalidPath extends Schema.TaggedError<InvalidPath, { readonly brand: unique symbol }>()(
  "FileSystemInvalidPath",
  {
    path: Schema.String,
  },
) {}

class Failed extends Schema.TaggedError<Failed, { readonly brand: unique symbol }>()(
  "FileSystemFailed",
  {
    path: Schema.String,
    cause: Schema.Defect(),
  },
) {}

export const fileSystemRpcError = Schema.Union([
  NotFound,
  AlreadyExists,
  TypeMismatch,
  DirectoryNotEmpty,
  PermissionDenied,
  InvalidPath,
  Failed,
]);

type FileSystemRpcError = typeof fileSystemRpcError.Type;

export const toRpc = (error: FileSystemError): FileSystemRpcError =>
  Match.value(error.reason).pipe(
    Match.tag("FileSystemNotFound", (reason) => new NotFound({ path: reason.path })),
    Match.tag("FileSystemAlreadyExists", (reason) => new AlreadyExists({ path: reason.path })),
    Match.tag(
      "FileSystemTypeMismatch",
      (reason) => new TypeMismatch({ path: reason.path, expected: reason.expected }),
    ),
    Match.tag(
      "FileSystemDirectoryNotEmpty",
      (reason) => new DirectoryNotEmpty({ path: reason.path }),
    ),
    Match.tag(
      "FileSystemPermissionDenied",
      (reason) => new PermissionDenied({ path: reason.path }),
    ),
    Match.tag("FileSystemInvalidPath", (reason) => new InvalidPath({ path: reason.path })),
    Match.tag(
      "FileSystemFailed",
      (reason) => new Failed({ path: reason.path, cause: reason.cause }),
    ),
    Match.exhaustive,
  );

const fromRpc = (error: FileSystemRpcError): FileSystemError =>
  Match.value(error).pipe(
    Match.tag("FileSystemNotFound", (reason) => FileSystemError.notFound(reason.path)),
    Match.tag("FileSystemAlreadyExists", (reason) => FileSystemError.alreadyExists(reason.path)),
    Match.tag("FileSystemTypeMismatch", (reason) =>
      FileSystemError.typeMismatch(reason.path, reason.expected),
    ),
    Match.tag("FileSystemDirectoryNotEmpty", (reason) =>
      FileSystemError.directoryNotEmpty(reason.path),
    ),
    Match.tag("FileSystemPermissionDenied", (reason) =>
      FileSystemError.permissionDenied(reason.path),
    ),
    Match.tag("FileSystemInvalidPath", (reason) => FileSystemError.invalidPath(reason.path)),
    Match.tag("FileSystemFailed", (reason) => FileSystemError.failed(reason.path, reason.cause)),
    Match.exhaustive,
  );

export const errorOf =
  (path: string) =>
  (error: FileSystemRpcError | RpcClientError): FileSystemError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => FileSystemError.failed(path, failure)),
      Match.orElse(fromRpc),
    );
