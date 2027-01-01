import {
  type ByteSize,
  Context,
  Effect,
  FileSystem,
  Formatter,
  Layer,
  Match,
  Path,
  Schema,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

export type FileType = "file" | "directory" | "other";

type FileTypeEncoded = FileType;

export const FileType: Schema.Literals<readonly ["file", "directory", "other"]> = Schema.Literals([
  "file",
  "directory",
  "other",
]).annotate({ identifier: "FileType" }) satisfies Schema.Codec<FileType, FileTypeEncoded>;

export interface DirectoryEntry {
  readonly name: string;
  readonly type: FileType;
  readonly size?: ByteSize.ByteSize;
}

export interface FileSystemEnv {
  readonly readFile: (path: string) => Effect.Effect<Uint8Array, FileSystemError>;

  readonly writeFile: (path: string, data: Uint8Array) => Effect.Effect<void, FileSystemError>;

  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<DirectoryEntry>, FileSystemError>;

  readonly makeDirectory: (path: string) => Effect.Effect<void, FileSystemError>;

  readonly remove: (path: string) => Effect.Effect<void, FileSystemError>;

  readonly exists: (path: string) => Effect.Effect<boolean, FileSystemError>;
}

export const FileSystemEnv = Context.Service<FileSystemEnv, FileSystemEnv>(
  "@trajs/env/FileSystemEnv",
);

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
    return `File already exists: '${this.path}'`;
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

export class FileSystemFailed extends Schema.TaggedError<
  FileSystemFailed,
  { readonly brand: unique symbol }
>()("FileSystemFailed", {
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `File system operation failed on '${this.path}': ${Formatter.format(this.cause)}`;
  }
}

class FileSystemTooLarge extends Schema.TaggedError<
  FileSystemTooLarge,
  { readonly brand: unique symbol }
>()("FileSystemTooLarge", {
  path: Schema.String,
}) {
  override get message(): string {
    return `File too large: '${this.path}'`;
  }
}

export type FileSystemErrorReason =
  | FileSystemInvalidPath
  | FileSystemNotFound
  | FileSystemAlreadyExists
  | FileSystemPermissionDenied
  | FileSystemTooLarge
  | FileSystemFailed;

type FileSystemErrorReasonEncoded =
  | Readonly<{ _tag: "FileSystemInvalidPath"; path: string }>
  | Readonly<{ _tag: "FileSystemNotFound"; path: string }>
  | Readonly<{ _tag: "FileSystemAlreadyExists"; path: string }>
  | Readonly<{ _tag: "FileSystemPermissionDenied"; path: string }>
  | Readonly<{ _tag: "FileSystemTooLarge"; path: string }>
  | Readonly<{ _tag: "FileSystemFailed"; path: string; cause: Schema.Json }>;

const reasons = [
  FileSystemInvalidPath,
  FileSystemNotFound,
  FileSystemAlreadyExists,
  FileSystemPermissionDenied,
  FileSystemTooLarge,
  FileSystemFailed,
] as const;

export const FileSystemErrorReason: Schema.Union<typeof reasons> = Schema.Union(reasons).annotate({
  identifier: "FileSystemErrorReason",
}) satisfies Schema.Codec<FileSystemErrorReason, FileSystemErrorReasonEncoded>;

export class FileSystemError extends Schema.TaggedError<
  FileSystemError,
  { readonly brand: unique symbol }
>()("FileSystemError", {
  reason: FileSystemErrorReason,
}) {
  static readonly invalidPath = (path: string) =>
    new FileSystemError({ reason: new FileSystemInvalidPath({ path }) });

  static readonly notFound = (path: string) =>
    new FileSystemError({ reason: new FileSystemNotFound({ path }) });

  static readonly alreadyExists = (path: string) =>
    new FileSystemError({ reason: new FileSystemAlreadyExists({ path }) });

  static readonly permissionDenied = (path: string) =>
    new FileSystemError({ reason: new FileSystemPermissionDenied({ path }) });

  static readonly tooLarge = (path: string) =>
    new FileSystemError({ reason: new FileSystemTooLarge({ path }) });

  static readonly failed = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemFailed({ path, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

const isPath = (path: string): boolean =>
  path.length > 0 &&
  !path.startsWith("/") &&
  !path.includes("\\") &&
  !path.includes("\0") &&
  !/^[a-z]:/iu.test(path) &&
  !path.split("/").includes("..");

const isEntry = (path: string): boolean =>
  isPath(path) && path !== "." && !path.endsWith("/.") && !path.endsWith("/");

const invalidPath = (path: string) => Effect.fail(FileSystemError.invalidPath(path));

export const readFile = (path: string): Effect.Effect<Uint8Array, FileSystemError, FileSystemEnv> =>
  isEntry(path) ? FileSystemEnv.use((fs) => fs.readFile(path)) : invalidPath(path);

export const writeFile = (
  path: string,
  data: Uint8Array,
): Effect.Effect<void, FileSystemError, FileSystemEnv> =>
  isEntry(path) ? FileSystemEnv.use((fs) => fs.writeFile(path, data)) : invalidPath(path);

export const readFileString = (
  path: string,
): Effect.Effect<string, FileSystemError, FileSystemEnv> =>
  readFile(path).pipe(Effect.map((data) => new TextDecoder().decode(data)));

export const writeFileString = (
  path: string,
  data: string,
): Effect.Effect<void, FileSystemError, FileSystemEnv> =>
  Effect.suspend(() => writeFile(path, new TextEncoder().encode(data)));

export const readDirectory = (
  path: string,
): Effect.Effect<ReadonlyArray<DirectoryEntry>, FileSystemError, FileSystemEnv> =>
  isPath(path) ? FileSystemEnv.use((fs) => fs.readDirectory(path)) : invalidPath(path);

export const makeDirectory = (path: string): Effect.Effect<void, FileSystemError, FileSystemEnv> =>
  isPath(path) ? FileSystemEnv.use((fs) => fs.makeDirectory(path)) : invalidPath(path);

export const remove = (path: string): Effect.Effect<void, FileSystemError, FileSystemEnv> =>
  isEntry(path)
    ? FileSystemEnv.use((fs) => fs.remove(path)).pipe(
        Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.void),
      )
    : invalidPath(path);

export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystemEnv> =>
  isPath(path)
    ? FileSystemEnv.use((fs) => fs.exists(path)).pipe(
        Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
      )
    : invalidPath(path);

const errorOf = (path: string, error: PlatformError): FileSystemError =>
  Match.value(error.reason).pipe(
    Match.tag("NotFound", () => FileSystemError.notFound(path)),
    Match.tag("AlreadyExists", () => FileSystemError.alreadyExists(path)),
    Match.tag("PermissionDenied", () => FileSystemError.permissionDenied(path)),
    Match.tag("BadArgument", () => FileSystemError.invalidPath(path)),
    Match.orElse(() => FileSystemError.failed(path, error)),
  );

const fileType = Match.type<FileSystem.File.Type>().pipe(
  Match.when("Directory", () => "directory" as const),
  Match.when("File", () => "file" as const),
  Match.orElse(() => "other" as const),
);

export const layerFileSystem: Layer.Layer<FileSystemEnv, never, FileSystem.FileSystem> =
  Layer.effect(
    FileSystemEnv,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const paths = yield* Path.Path;
      const failed = (path: string) => (error: PlatformError) => errorOf(path, error);

      return {
        readFile: (path) =>
          isEntry(path) ? fs.readFile(path).pipe(Effect.mapError(failed(path))) : invalidPath(path),
        writeFile: (path, data) => {
          if (!isEntry(path)) return invalidPath(path);

          const parent = paths.dirname(path);

          const ensureParent =
            parent === "." ? Effect.void : fs.makeDirectory(parent, { recursive: true });

          return ensureParent.pipe(
            Effect.andThen(fs.writeFile(path, data)),
            Effect.mapError(failed(path)),
          );
        },
        readDirectory: (path) =>
          isPath(path)
            ? fs.readDirectoryEntries(path).pipe(
                Effect.map((entries) =>
                  entries.map(({ name, type }) => ({ name, type: fileType(type) })),
                ),
                Effect.mapError(failed(path)),
              )
            : invalidPath(path),
        makeDirectory: (path) =>
          isPath(path)
            ? fs.makeDirectory(path, { recursive: true }).pipe(Effect.mapError(failed(path)))
            : invalidPath(path),
        remove: (path) =>
          isEntry(path)
            ? fs.remove(path, { recursive: true, force: true }).pipe(Effect.mapError(failed(path)))
            : invalidPath(path),
        exists: (path) =>
          isPath(path) ? fs.exists(path).pipe(Effect.mapError(failed(path))) : invalidPath(path),
      } satisfies FileSystemEnv;
    }),
  ).pipe(Layer.provide(Path.layer));
