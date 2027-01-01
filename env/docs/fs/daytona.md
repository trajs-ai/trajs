# Daytona

Daytona's modern TypeScript SDK exposes file operations through `sandbox.fs`, backed by Toolbox file endpoints and SSE watch. The types below follow the current TypeScript SDK documentation.

```ts
type FilesystemEventType =
  | "create"
  | "write"
  | "remove"
  | "rename"
  | "chmod"
  | (string & {});

interface FileInfo {
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  /** Symbolic mode, e.g. "-rw-r--r--" or "drwxr-xr-x". */
  mode: string;
  /** Four-digit octal permissions, e.g. "0644". */
  permissions: string;
  /** Numeric owner id rendered as a string. */
  owner: string;
  /** Numeric group id rendered as a string. */
  group: string;
  /** RFC 3339 timestamp. */
  modifiedAt: string;
  /** Go-style formatted modification time. */
  modTime: string;
}

interface FilesystemEvent {
  type: FilesystemEventType;
  name: string;
  isDir: boolean;
  timestampMs: number;
}

interface FileMatch {
  file: string;
  /** One-based line number. */
  line: number;
  content: string;
}

interface ReplaceResult {
  file: string;
  success: boolean;
  error?: string;
}

interface FileSearchResult<T> extends ListResult<T> {
  /** Absolute paths below root that could not be read; at most 1000. */
  skipped: readonly string[];
}

interface ListResult<T> {
  items: T[];
  nextCursor?: string;
}

interface BulkReadError {
  path: string;
  code?: string;
  message: string;
  source?: string;
}

interface BulkReadResult {
  files: Readonly<Record<string, Uint8Array>>;
  errors: readonly BulkReadError[];
}

interface BulkWriteFile {
  path: string;
  bytes: number;
}

interface BulkWriteResult {
  files: readonly BulkWriteFile[];
  errors: readonly string[];
}

interface WatchHandle {
  readonly exitError: Error | undefined;
  stop(): Promise<void>;
  waitForExit(): Promise<Error | undefined>;
}

interface ReadFileOptions {
  maxResponseBytes?: number | null;
}

interface ReadManyOptions {
  maxResponseBytes?: number | null;
}

interface WriteFileOptions {
  atomic?: boolean;
}

interface WriteManyOptions {
  atomic?: boolean;
}

interface UploadFileOptions {
  onProgress?: (progress: unknown) => void;
  signal?: AbortSignal;
  atomic?: boolean;
}

interface DownloadFileOptions {
  onProgress?: (progress: unknown) => void;
  signal?: AbortSignal;
}

interface ListFilesOptions {
  /** Defaults to the sandbox default of 1; accepts 1 to 32. */
  depth?: number;
}

interface MkdirOptions {
  /** Octal permission bits; default "0755". */
  mode?: string;
}

interface MoveOptions {
  timeoutSeconds?: number;
}

interface RemoveOptions {
  recursive?: boolean;
  timeoutSeconds?: number;
}

interface ReplaceOptions {
  timeoutSeconds?: number;
}

interface FileSearchOptions {
  timeoutSeconds?: number;
}

interface FilePermissionsOptions {
  mode?: string;
  owner?: string;
  group?: string;
  timeoutSeconds?: number;
}

interface PresignedUrlOptions {
  /** Whole seconds, 1 to 604800; default 3600. */
  expiresInSeconds?: number;
}

interface WatchDirOptions {
  recursive?: boolean;
  onExit?: (error?: Error) => void | Promise<void>;
  onOverflow?: () => void | Promise<void>;
}

interface FileSystemService {
  readText(path: string, options?: ReadFileOptions): Promise<string>;
  readBytes(path: string, options?: ReadFileOptions): Promise<Uint8Array>;
  readMany(
    paths: readonly string[],
    options?: ReadManyOptions,
  ): Promise<BulkReadResult>;
  writeText(
    path: string,
    text: string,
    options?: WriteFileOptions,
  ): Promise<void>;
  writeBytes(
    path: string,
    data: Uint8Array | ArrayBuffer | ArrayBufferView,
    options?: WriteFileOptions,
  ): Promise<void>;
  writeMany(
    files: Readonly<
      Record<string, Uint8Array | ArrayBuffer | ArrayBufferView>
    >,
    options?: WriteManyOptions,
  ): Promise<BulkWriteResult>;
  uploadFile(
    localPath: string,
    remotePath: string,
    options?: UploadFileOptions,
  ): Promise<void>;
  downloadFile(
    remotePath: string,
    localPath: string,
    options?: DownloadFileOptions,
  ): Promise<void>;
  list(
    path: string,
    options?: ListFilesOptions,
  ): Promise<ListResult<FileInfo>>;
  stat(path: string): Promise<FileInfo>;
  mkdir(path: string, options?: MkdirOptions): Promise<void>;
  remove(path: string, options?: RemoveOptions): Promise<void>;
  move(
    source: string,
    destination: string,
    options?: MoveOptions,
  ): Promise<void>;
  chmod(path: string, permissions: FilePermissionsOptions): Promise<void>;
  glob(
    path: string,
    pattern: string,
    options?: FileSearchOptions,
  ): Promise<FileSearchResult<string>>;
  grep(
    path: string,
    pattern: string,
    options?: FileSearchOptions,
  ): Promise<FileSearchResult<FileMatch>>;
  replace(
    files: readonly string[],
    pattern: string,
    newValue: string,
    options?: ReplaceOptions,
  ): Promise<ListResult<ReplaceResult>>;
  presignedDownloadUrl(
    path: string,
    options?: PresignedUrlOptions,
  ): Promise<string>;
  presignedUploadUrl(
    path: string,
    options?: PresignedUrlOptions,
  ): Promise<string>;
  watchDir(
    path: string,
    onEvent: (event: FilesystemEvent) => void | Promise<void>,
    options?: WatchDirOptions,
  ): Promise<WatchHandle>;
}
```

### API semantics

- `readText`: reads UTF-8 text into memory. Only valid UTF-8 is accepted; otherwise throws `BadRequestError` with the decoder `TypeError` as `cause`. A leading BOM is preserved as `\uFEFF`. Bounded by `maxResponseBytes` (`0`/`null` semantics as noted on the type); exceeding it throws `PayloadTooLargeError` before reading the full body. There is no total deadline, but no bytes moving for the request timeout raises `ClientTimeoutError`.
- `readBytes`: reads raw bytes into memory with the same size and timeout semantics as `readText`; use `downloadFile` for large files or untrusted sandbox content.
- `readMany`: reads multiple files in one multipart response; a missing file becomes an entry in `errors` rather than failing the call. Each path is read once and appears exactly once in `files` or `errors`; the whole multipart body is bounded by `maxResponseBytes`. Malformed responses or duplicate/missing paths throw `BadRequestError`.
- `writeText` / `writeBytes`: write a file and return `void`; create missing parents, overwrite existing regular files, and reject non-regular destinations. `writeText` writes UTF-8 text; `writeBytes` accepts `Uint8Array`, `ArrayBuffer` or `ArrayBufferView`. `atomic=true` writes a temporary file in the destination directory and renames it into place.
- `writeMany`: writes multiple absolute-path files in one request, reporting partial success per file (`files` and `errors`) without rolling back earlier writes. `atomic` replaces each file atomically; an unsupported mount fails only that file while others continue.
- `uploadFile`: streams a local path to the sandbox without buffering the whole body in memory; Node.js only. No request size cap, bounded by sandbox storage; supports progress callbacks and cancellation. Writes in place by default, so a failed/cancelled upload can leave a truncated destination. `atomic=true` writes a temporary file in the destination directory and renames it; on a volume mount it fails with `AtomicUploadUnsupportedError`, and the SDK never retries non-atomically. Progress callback errors are swallowed.
- `downloadFile`: streams a sandbox file to a local path; Node.js only. Writes to a random temporary file in the destination directory and renames on success; a `localPath` that is a directory or a symlink to a directory throws `BadRequestError` before any request. Progress callback errors are swallowed. No request size cap.
- `list`: lists a directory and returns one page `{ items, nextCursor }`. `depth` defaults to 1 and accepts 1–32; recursive listings over 10,000 entries are refused by the sandbox with `BadRequestError` (reduce depth). Does not descend symlinks; entry order is unspecified. Each `FileInfo` carries a full path, owner/group, octal and symbolic mode, `modifiedAt`/`modTime` and other fields.
- `stat`: returns metadata for one entry; when the path itself is a symlink, describes the link itself, not its target.
- `mkdir`: recursively creates missing parents, defaulting to mode `0755`; an existing directory succeeds and its mode is set again.
- `remove`: removes a file or directory; removing a directory requires `recursive=true` (or API `recursive=1`); a symlink removes the link itself.
- `move`: moves or renames, creates missing destination parents, rejects an existing destination with 409 `CONFLICT`, refuses moving a directory inside itself, and falls back to copy when crossing filesystems. The SDK does not retry timed-out or failed moves; after a timeout check the destination with `stat` before retrying.
- `chmod`: sets mode and, where the platform supports it, owner/group. On Linux, changing permissions/ownership of a symlink changes its target, not the link; unsupported ownership changes return `UNSUPPORTED_OPERATION`.
- `glob`: recursively walks from absolute `path`, matching basenames against a glob; files, directories and `path` itself can match. Supports only `*` (any run) and `?` (one character), with no character classes or braces; `**` is the same as `*`; does not follow symlinks. Unreadable subdirectories go into `skipped` (at most 1,000); only an unreadable root throws `FileAccessDeniedError`.
- `grep`: recursively searches file contents for the literal UTF-8 substring `pattern`, returning one-based line matches `{ file, line, content }`; skips non-regular files and unreadable paths (`skipped`, at most 1,000); non-UTF-8 files are skipped; only an unreadable root throws `FileAccessDeniedError`.
- `replace`: replaces the literal `pattern` with `newValue` in `files`; rewrites regular files in place, preserves owner and mode, returns per-file `{ file, success, error? }`, and does not roll back earlier files. Permission denials return 403 at the API layer; other per-file failures stay in the result (non-UTF-8 files are reported as failed).
- `presignedDownloadUrl` / `presignedUploadUrl`: URLs signed by the sandbox API, bound to one path and one method, default 3,600 seconds, with `expiresInSeconds` ranging 1 to 604,800 (7 days). Signed URLs work repeatedly until expiry or signing-key rotation; after rotation old URLs can remain valid for up to 30 seconds. A sandbox access token with `toolbox:fs` can perform file operations but cannot sign or rotate presigned URLs.
- `watchDir`: opens an SSE stream for a directory and resolves to `WatchHandle` after the `start` handshake. Event types are an open string set, currently `create`, `write`, `remove`, `rename`, `chmod`; `name` is relative to the watched directory, `isDir` marks directory changes, and `timestampMs` is Unix milliseconds. `recursive` includes subdirectories created later. A sandbox allows at most 128 concurrent watches, and one watch covers at most 4,096 directories; dropped events trigger `onOverflow`, and the caller must relist because events were lost. Callbacks run serially in order and are awaited; a failing `onEvent` or `onOverflow` ends the watch with that error as `exitError` passed to `onExit`. More than 4,096 events or 1 MiB before `start` rejects with `BadRequestError`; after `start`, an event larger than the client's `maxResponseBytes` ends with `PayloadTooLargeError`. `stop()` drops undelivered events.

### Additional information

- Toolbox file endpoints live at `{toolboxProxyUrl}/{sandboxId}` with `Authorization: Bearer YOUR_API_KEY`; endpoints include `GET`/`DELETE /files`, `/files/info`, `/files/folder`, `/files/upload`, `/files/bulk-upload`, `/files/download`, `/files/bulk-download`, `/files/move`, `/files/permissions`, `/files/find`, `/files/search`, `/files/replace` and `/files/watch`. Presigned URLs are signed through the sandbox API at `/sandboxes/{sandboxId}/files/sign`.
- Path rules: the current API and v2/new SDK require absolute paths (Linux `/`-rooted; Windows accepts drive or UNC paths); relative or empty paths return `INVALID_FILE_PATH`/throw `BadRequestError`. `GET /files` without `path` uses the sandbox default working directory. Legacy v0 SDK examples resolve relative paths against the sandbox user's home.
- Error codes: the API uses `BAD_REQUEST`, `INVALID_FILE_PATH`, `FILE_ACCESS_DENIED`, `FILE_NOT_FOUND`, `CONFLICT`, `ATOMIC_UPLOAD_UNSUPPORTED`, `UNSUPPORTED_OPERATION`, `PAYLOAD_TOO_LARGE` and other `ErrorEnvelope` codes (`code`, `message`, `source`, optional `trace_id`). SDKs map them to `BadRequestError`, `FileAccessDeniedError`, `PayloadTooLargeError`, `AtomicUploadUnsupportedError`, etc.
- In `FileInfo`, `mode` is symbolic (directories prefixed `d`, links `L`) and `permissions` is four-digit octal; `modTime` is the sandbox's formatted string, so prefer RFC 3339 `modifiedAt`.
- There is no remote-to-remote copy API, only `move`. File watching is directory-only. Legacy v0 SDK method names `listFiles` / `findFiles` / `replaceInFiles` correspond to current `list` / `grep` / `replace`.
