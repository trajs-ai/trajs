import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Data, Effect, Match, Option, Predicate, Stream } from "effect";
import git, { type FsClient } from "isomorphic-git";
import http from "isomorphic-git/http/web";

export { git };

class FileSystemNodeError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const codeOf = (error: FileSystemError): string =>
  Match.value(error.reason).pipe(
    Match.tag("FileSystemNotFound", () => "ENOENT"),
    Match.tag("FileSystemAlreadyExists", () => "EEXIST"),
    Match.tag("FileSystemTypeMismatch", ({ expected }) =>
      expected === "file" ? "EISDIR" : "ENOTDIR",
    ),
    Match.tag("FileSystemDirectoryNotEmpty", () => "ENOTEMPTY"),
    Match.tag("FileSystemPermissionDenied", () => "EACCES"),
    Match.tag("FileSystemInvalidPath", () => "EINVAL"),
    Match.orElse(() => "EIO"),
  );

const errorOf = (error: Error): Error => {
  if (!(error instanceof FileSystemError)) return error;

  return new FileSystemNodeError(error.message, codeOf(error));
};

const run = <A>(effect: Effect.Effect<A, FileSystemError>): Promise<A> =>
  effect.pipe(Effect.runPromise).catch((error: Error) => Promise.reject(errorOf(error)));

type ReadFileOptions = string | { readonly encoding?: string | null | undefined };

const encodingOf = (options?: ReadFileOptions): string | undefined => {
  if (Predicate.isString(options)) return options;

  if (options === undefined) return undefined;

  return options.encoding ?? undefined;
};

const text = (data: string | Uint8Array, options?: ReadFileOptions): string | Uint8Array => {
  const encoding = encodingOf(options);

  if (encoding === undefined || encoding === "buffer") return data;

  if (encoding !== "utf8" && encoding !== "utf-8")
    throw new TypeError(`Unsupported encoding: ${encoding}`);

  return Predicate.isString(data) ? data : new TextDecoder().decode(data);
};

const stats = (type: "file" | "directory", size: number, modifiedAt: Date) => ({
  size,
  mode: type === "directory" ? 0o40755 : 0o100644,
  mtime: modifiedAt,
  ctime: modifiedAt,
  isFile: () => type === "file",
  isDirectory: () => type === "directory",
  isSymbolicLink: () => false,
});

const unsupported = (operation: string): Promise<never> =>
  Promise.reject(new FileSystemNodeError(`${operation} is not supported`, "ENOSYS"));

type BoundFunction<Operation> = Operation extends (options: infer Options) => infer Result
  ? Options extends { readonly fs: FsClient }
    ? (options: Omit<Options, "fs">) => Effect.Effect<Awaited<Result>, GitError>
    : Operation
  : Operation;

export class GitError extends Data.TaggedError("GitError")<{
  readonly cause: unknown;
}> {
  override get message(): string {
    return this.cause instanceof Error ? this.cause.message : String(this.cause);
  }
}

const bindOperation =
  <Options extends { readonly fs: FsClient }, Result>(
    fs: FsClient,
    operation: (options: Options) => Promise<Result>,
  ) =>
  (options: Omit<Options, "fs">): Effect.Effect<Result, GitError> => {
    // SAFETY: `options` is the operation's options with the required filesystem removed.
    return Effect.tryPromise({
      try: () => operation({ ...options, fs } as Options),
      catch: (cause) => new GitError({ cause }),
    });
  };

export interface Client {
  readonly clone: (
    options: Omit<Parameters<typeof git.clone>[0], "fs" | "http">,
  ) => Effect.Effect<Awaited<ReturnType<typeof git.clone>>, GitError>;
  readonly init: BoundFunction<typeof git.init>;
  readonly add: BoundFunction<typeof git.add>;
  readonly commit: BoundFunction<typeof git.commit>;
  readonly listBranches: BoundFunction<typeof git.listBranches>;
  readonly listFiles: BoundFunction<typeof git.listFiles>;
  readonly log: BoundFunction<typeof git.log>;
  readonly status: BoundFunction<typeof git.status>;
  readonly statusMatrix: BoundFunction<typeof git.statusMatrix>;
  readonly call: <Options extends Record<string, unknown>, Result>(
    operation: (options: Options & { readonly fs: FsClient }) => Promise<Result>,
    options: Options,
  ) => Effect.Effect<Result, GitError>;
}

const bind = (fs: FsClient): Client => ({
  clone: (options) =>
    Effect.tryPromise({
      try: () => git.clone({ ...options, fs, http }),
      catch: (cause) => new GitError({ cause }),
    }),
  init: bindOperation(fs, git.init),
  add: bindOperation(fs, git.add),
  commit: bindOperation(fs, git.commit),
  listBranches: bindOperation(fs, git.listBranches),
  listFiles: bindOperation(fs, git.listFiles),
  log: bindOperation(fs, git.log),
  status: bindOperation(fs, git.status),
  statusMatrix: bindOperation(fs, git.statusMatrix),
  call: (operation, options) =>
    Effect.tryPromise({
      try: () => operation({ ...options, fs }),
      catch: (cause) => new GitError({ cause }),
    }),
});

export const fileSystem = FileSystemEnv.FileSystemEnv.use((fileSystem) =>
  Effect.succeed<FsClient>({
    promises: {
      readFile: (path: string, options?: ReadFileOptions) =>
        run(fileSystem.read(path).pipe(Stream.mkUint8Array)).then((data) => text(data, options)),
      writeFile: (path: string, data: string | Uint8Array) =>
        run(
          fileSystem.write(path, Predicate.isString(data) ? new TextEncoder().encode(data) : data),
        ),
      unlink: (path: string) => run(fileSystem.remove(path)),
      readdir: (path: string) =>
        run(fileSystem.readDirectory(path)).then((entries) => entries.map((entry) => entry.name)),
      mkdir: (path: string, options?: { readonly recursive?: boolean }) =>
        run(fileSystem.makeDirectory(path, { recursive: options?.recursive })),
      rmdir: (path: string, options?: { readonly recursive?: boolean }) =>
        run(fileSystem.remove(path, { recursive: options?.recursive })),
      stat: (path: string) =>
        run(fileSystem.stat(path)).then((info) =>
          stats(
            info.type,
            info.size,
            Option.getOrElse(info.modifiedAt, () => new Date(0)),
          ),
        ),
      lstat: (path: string) =>
        run(fileSystem.stat(path)).then((info) =>
          stats(
            info.type,
            info.size,
            Option.getOrElse(info.modifiedAt, () => new Date(0)),
          ),
        ),
      readlink: () => unsupported("readlink"),
      symlink: () => unsupported("symlink"),
    },
  }),
);

export const client = fileSystem.pipe(Effect.map(bind));
