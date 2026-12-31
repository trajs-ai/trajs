import {
  ByteSize,
  Context,
  DateTime,
  Effect,
  FileSystem,
  Formatter,
  Layer,
  Match,
  Option,
  Path,
  Schema,
  Stream,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

export const FileType = Schema.Literals(["file", "directory"]);

export type FileType = typeof FileType.Type;

export const Mode = Schema.String.check(Schema.isPattern(/^0[0-7]{3}$/u));

export type Mode = typeof Mode.Type;

const ModifiedAt = Schema.String.check(
  Schema.isPattern(
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/iu,
    { expected: "an RFC 3339 timestamp" },
  ),
  Schema.makeFilter((value) => {
    const date = value.slice(0, 10);

    return (
      DateTime.make(date).pipe(Option.exists((day) => DateTime.formatIsoDateUtc(day) === date)) ||
      "Expected a valid calendar date"
    );
  }),
  Schema.makeFilter((value) => {
    if (value.slice(17, 19) !== "60") return true;

    const before = DateTime.make(value.replace(":60", ":59"));

    return (
      before.pipe(
        Option.exists((time) => {
          const next = DateTime.add(time, { seconds: 1 });

          return DateTime.getPartUtc(next, "month") !== DateTime.getPartUtc(time, "month");
        }),
      ) || "Expected a leap second at the end of a UTC month"
    );
  }),
);

const MetadataFields = {
  type: FileType,
  size: Schema.Natural,
  modifiedAt: ModifiedAt,
  mode: Schema.optionalKey(Mode),
} as const;

const MetadataKeys = { modifiedAt: "modified_at" } as const;

export type FileMetadata = Readonly<{
  type: FileType;
  size: number;
  modifiedAt: string;
  mode?: Mode;
}>;

type FileMetadataEncoded = Readonly<{
  type: FileType;
  size: number;
  modified_at: string;
  mode?: Mode;
}>;

export const FileMetadata: Schema.encodeKeys<
  Schema.Struct<typeof MetadataFields>,
  typeof MetadataKeys
> = Schema.Struct(MetadataFields)
  .pipe(Schema.encodeKeys(MetadataKeys))
  .annotate({ identifier: "FileMetadata" }) satisfies Schema.Codec<
  FileMetadata,
  FileMetadataEncoded
>;

export type FileEntry = FileMetadata & Readonly<{ name: string }>;

type FileEntryEncoded = FileMetadataEncoded & Readonly<{ name: string }>;

const EntryFields = {
  name: Schema.String,
  ...MetadataFields,
} as const;

export const FileEntry: Schema.encodeKeys<
  Schema.Struct<typeof EntryFields>,
  typeof MetadataKeys
> = Schema.Struct(EntryFields)
  .pipe(Schema.encodeKeys(MetadataKeys))
  .annotate({ identifier: "FileEntry" }) satisfies Schema.Codec<FileEntry, FileEntryEncoded>;

export type DirectoryListing = Readonly<{
  path: string;
  entries: ReadonlyArray<FileEntry>;
}>;

type DirectoryListingEncoded = Readonly<{
  path: string;
  entries: ReadonlyArray<FileEntryEncoded>;
}>;

export const DirectoryListing: Schema.Struct<{
  readonly path: Schema.String;
  readonly entries: Schema.$Array<typeof FileEntry>;
}> = Schema.Struct({
  path: Schema.String,
  entries: Schema.Array(FileEntry),
}).annotate({ identifier: "DirectoryListing" }) satisfies Schema.Codec<
  DirectoryListing,
  DirectoryListingEncoded
>;

export interface WriteOptions {
  readonly mode?: Mode | undefined;
}

export interface CreateFileOptions extends WriteOptions {
  readonly exclusive?: boolean | undefined;
}

export interface MakeDirectoryOptions {
  readonly recursive?: boolean | undefined;
  readonly mode?: Mode | undefined;
}

export interface RemoveOptions {
  readonly recursive?: boolean | undefined;
  readonly force?: boolean | undefined;
}

export interface FileSystemEnv {
  readonly stat: (path: string) => Effect.Effect<FileMetadata, FileSystemError>;

  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<FileEntry>, FileSystemError>;

  readonly createFile: (
    path: string,
    options?: CreateFileOptions,
  ) => Effect.Effect<void, FileSystemError>;

  readonly makeDirectory: (
    path: string,
    options?: MakeDirectoryOptions,
  ) => Effect.Effect<void, FileSystemError>;

  readonly remove: (path: string, options?: RemoveOptions) => Effect.Effect<void, FileSystemError>;

  readonly rename: (from: string, to: string) => Effect.Effect<void, FileSystemError>;

  readonly read: (path: string) => Stream.Stream<Uint8Array, FileSystemError>;

  readonly write: (
    path: string,
    data: Uint8Array,
    options?: WriteOptions,
  ) => Effect.Effect<void, FileSystemError>;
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

export const FileSystemErrorReason = Schema.Union([
  FileSystemInvalidPath,
  FileSystemNotFound,
  FileSystemAlreadyExists,
  FileSystemPermissionDenied,
  FileSystemFailed,
]);

export type FileSystemErrorReason = typeof FileSystemErrorReason.Type;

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

  static readonly failed = (path: string, cause: unknown) =>
    new FileSystemError({ reason: new FileSystemFailed({ path, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

export const read = (path: string): Stream.Stream<Uint8Array, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.useSync((fileSystem) => fileSystem.read(path)).pipe(Stream.unwrap);

export const list = (
  path: string,
): Effect.Effect<ReadonlyArray<FileEntry>, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.use((fileSystem) => fileSystem.readDirectory(path));

export const exists = (path: string): Effect.Effect<boolean, FileSystemError, FileSystemEnv> =>
  FileSystemEnv.use((fileSystem) => fileSystem.stat(path)).pipe(
    Effect.as(true),
    Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.succeed(false)),
  );

const errorOf = (path: string, error: PlatformError): FileSystemError =>
  Match.value(error.reason).pipe(
    Match.tag("NotFound", () => FileSystemError.notFound(path)),
    Match.tag("AlreadyExists", () => FileSystemError.alreadyExists(path)),
    Match.tag("PermissionDenied", () => FileSystemError.permissionDenied(path)),
    Match.tag("BadArgument", () => FileSystemError.invalidPath(path)),
    Match.orElse(() => FileSystemError.failed(path, error)),
  );

const parseMode = (mode: Mode): number => Number.parseInt(mode, 8);

const formatMode = (mode: number): Mode => `0${(mode & 0o777).toString(8).padStart(3, "0")}`;

export const layerFileSystem: Layer.Layer<FileSystemEnv, never, FileSystem.FileSystem> =
  Layer.effect(
    FileSystemEnv,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const paths = yield* Path.Path;

      const failed = (path: string) => (error: PlatformError) => errorOf(path, error);

      const metadataOf = (
        path: string,
        info: FileSystem.File.Info,
      ): Effect.Effect<FileMetadata, FileSystemError> =>
        Option.match(info.mtime, {
          onNone: () =>
            Effect.fail(FileSystemError.failed(path, new Error("Missing modification time"))),
          onSome: (mtime) =>
            Effect.succeed({
              type: info.type === "Directory" ? "directory" : "file",
              size: Number(ByteSize.toBigInt(info.size)),
              modifiedAt: DateTime.formatIso(DateTime.fromDateUnsafe(mtime)),
              mode: formatMode(info.mode),
            }),
        });

      const stat = (path: string): Effect.Effect<FileMetadata, FileSystemError> =>
        fs.stat(path).pipe(
          Effect.mapError(failed(path)),
          Effect.flatMap((info) => metadataOf(path, info)),
        );

      const ensureParent = (path: string): Effect.Effect<void, FileSystemError> => {
        const parent = paths.dirname(path);

        if (parent === path || parent === ".") return Effect.void;

        return fs.makeDirectory(parent, { recursive: true }).pipe(Effect.mapError(failed(path)));
      };

      const applyMode = (
        path: string,
        mode: Mode | undefined,
      ): Effect.Effect<void, FileSystemError> =>
        mode === undefined
          ? Effect.void
          : fs.chmod(path, parseMode(mode)).pipe(Effect.mapError(failed(path)));

      return {
        stat,
        readDirectory: (path) =>
          fs.readDirectory(path).pipe(
            Effect.mapError(failed(path)),
            Effect.map((names) => names.sort()),
            Effect.flatMap((names) =>
              Effect.forEach(names, (name) => {
                const child = paths.join(path, name);

                return stat(child).pipe(Effect.map((metadata) => ({ name, ...metadata })));
              }),
            ),
          ),
        createFile: (path, options) => {
          const mode = options?.mode;

          return ensureParent(path).pipe(
            Effect.andThen(
              fs
                .writeFile(path, new Uint8Array(), {
                  flag: options?.exclusive === true ? "wx" : "w",
                  mode: mode === undefined ? undefined : parseMode(mode),
                })
                .pipe(Effect.mapError(failed(path))),
            ),
            Effect.andThen(applyMode(path, mode)),
          );
        },
        makeDirectory: (path, options) =>
          fs
            .makeDirectory(path, {
              recursive: options?.recursive ?? false,
              mode: options?.mode === undefined ? undefined : parseMode(options.mode),
            })
            .pipe(Effect.mapError(failed(path))),
        remove: (path, options) =>
          fs
            .remove(path, {
              recursive: options?.recursive ?? false,
              force: options?.force ?? false,
            })
            .pipe(Effect.mapError(failed(path))),
        rename: (from, to) => fs.rename(from, to).pipe(Effect.mapError(failed(from))),
        read: (path) => fs.stream(path).pipe(Stream.mapError(failed(path))),
        write: (path, data, options) => {
          const mode = options?.mode;

          return ensureParent(path).pipe(
            Effect.andThen(
              fs
                .writeFile(path, data, {
                  flag: "w",
                  mode: mode === undefined ? undefined : parseMode(mode),
                })
                .pipe(Effect.mapError(failed(path))),
            ),
            Effect.andThen(applyMode(path, mode)),
          );
        },
      } satisfies FileSystemEnv;
    }),
  ).pipe(Layer.provide(Path.layer));
