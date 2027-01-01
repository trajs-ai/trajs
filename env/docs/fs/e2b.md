# E2B

E2B's `sandbox.files` is a TypeScript wrapper over envd's filesystem gRPC/HTTP API; envd listens on port 49983, and the REST side also exposes `GET`/`POST /files` and `POST /files/compose`.

```ts
type Username = string;
type UploadData =
  | string
  | ArrayBuffer
  | Uint8Array
  | Blob
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

type FileType = "file" | "dir" | "symlink";
type FilesystemEventType = "chmod" | "create" | "remove" | "rename" | "write";

interface FilesystemRequestOpts {
  /** Affects relative-path resolution and ownership of created entries. */
  user?: Username;
  requestTimeoutMs?: number;
  signal?: AbortSignal;
}

interface FilesystemReadOpts extends FilesystemRequestOpts {
  gzip?: boolean;
  /** Idle timeout for format: "stream", in milliseconds. */
  streamIdleTimeoutMs?: number;
}

interface FilesystemWriteOpts extends FilesystemRequestOpts {
  gzip?: boolean;
  useOctetStream?: boolean;
  metadata?: Record<string, string>;
}

interface FilesystemListOpts extends FilesystemRequestOpts {
  /** Defaults to 1; must be >= 1. */
  depth?: number;
}

interface WatchOpts extends FilesystemRequestOpts {
  /** Defaults to 60_000; 0 disables the timeout. */
  timeoutMs?: number;
  onExit?: (err?: Error) => void | Promise<void>;
  recursive?: boolean;
  includeEntry?: boolean;
  allowNetworkMounts?: boolean;
}

interface WriteInfo {
  name: string;
  type?: FileType;
  path: string;
  metadata?: Record<string, string>;
}

interface EntryInfo extends WriteInfo {
  size: number;
  /** Numeric mode and permission bits. */
  mode: number;
  /** String form such as "rwxr-xr-x". */
  permissions: string;
  owner: string;
  group: string;
  modifiedTime?: Date;
  symlinkTarget?: string;
  symlinkTargetType?: "file" | "dir";
}

interface FilesystemEvent {
  /** Relative path to the affected entry. */
  name: string;
  type: FilesystemEventType;
  entry?: EntryInfo;
}

interface WatchHandle {
  stop(): Promise<void>;
}

interface SandboxFiles {
  read(
    path: string,
    opts?: FilesystemReadOpts & { format?: "text" },
  ): Promise<string>;
  read(
    path: string,
    opts: FilesystemReadOpts & { format: "bytes" },
  ): Promise<Uint8Array>;
  read(
    path: string,
    opts: FilesystemReadOpts & { format: "blob" },
  ): Promise<Blob>;
  read(
    path: string,
    opts: FilesystemReadOpts & { format: "stream" },
  ): Promise<ReadableStream<Uint8Array>>;

  write(
    path: string,
    data: UploadData,
    opts?: FilesystemWriteOpts,
  ): Promise<WriteInfo>;
  write(
    files: Array<{ path: string; data: UploadData }>,
    opts?: FilesystemWriteOpts,
  ): Promise<WriteInfo[]>;
  writeFiles(
    files: Array<{ path: string; data: UploadData }>,
    opts?: FilesystemWriteOpts,
  ): Promise<WriteInfo[]>;

  list(path: string, opts?: FilesystemListOpts): Promise<EntryInfo[]>;
  getInfo(path: string, opts?: FilesystemRequestOpts): Promise<EntryInfo>;
  exists(path: string, opts?: FilesystemRequestOpts): Promise<boolean>;
  makeDir(path: string, opts?: FilesystemRequestOpts): Promise<boolean>;
  rename(
    oldPath: string,
    newPath: string,
    opts?: FilesystemRequestOpts,
  ): Promise<EntryInfo>;
  remove(path: string, opts?: FilesystemRequestOpts): Promise<void>;
  watchDir(
    path: string,
    onEvent: (event: FilesystemEvent) => void | Promise<void>,
    opts?: WatchOpts,
  ): Promise<WatchHandle>;
}

interface SandboxFileUrls {
  uploadUrl(
    path?: string,
    opts?: { user?: Username; useSignatureExpiration?: number },
  ): Promise<string>;
  downloadUrl(
    path: string,
    opts?: { user?: Username; useSignatureExpiration?: number },
  ): Promise<string>;
}

/** envd REST-only surface; not exposed as an E2B SDK filesystem method. */
interface EnvdComposeApi {
  compose(input: {
    source_paths: string[];
    destination: string;
    username?: string;
  }): Promise<EntryInfo>;
}
```

### API semantics

- `read`: reads a file, defaulting to `format: "text"`, or `bytes`, `blob` or `stream`. HTTP responses support gzip and Range/conditional requests; `gzip: true` requests gzip encoding. `stream` returns a `ReadableStream`; `streamIdleTimeoutMs` bounds idle time while reading, not total duration, and the request timeout bounds only the initial handshake. No per-file size cap is documented (bounded by sandbox disk).
- `write` / `writeFiles`: writes one or multiple files. Data may be a string, `ArrayBuffer`, `Uint8Array`, `Blob`, `ReadableStream`, `AsyncIterable<Uint8Array>` or Node stream. Creates missing parents and overwrites existing files; returns `WriteInfo` (or an array for multiple files). Streamed uploads are unbuffered and use only `application/octet-stream`; `gzip: true` compresses on the fly; combining `useOctetStream: false` with stream data errors. `metadata` is stored as `user.e2b.*` extended attributes; keys and values must be printable US-ASCII, envd lowercases keys, and overwriting replaces the full metadata set—an upload without metadata clears all existing metadata (requires envd 0.6.2+).
- `list`: lists directory entries; `depth` defaults to 1 and `depth < 1` throws `InvalidArgumentError`. Does not follow symlinks. Returns `EntryInfo[]` with name, type, path, size, mode, permissions, owner, group, modifiedTime, symlinkTarget, symlinkTargetType and metadata (from `user.e2b.*` xattrs).
- `getInfo`: calls envd `Stat` for one entry; `exists` maps NotFound to `false` and rethrows other errors. Metadata is returned by `getInfo`, `list` and `rename`.
- `makeDir`: recursively creates directories and missing parents; if the directory already exists the SDK catches `AlreadyExists` and returns `false`, otherwise `true`; a non-directory path errors.
- `rename`: calls `Move` to rename `oldPath` to `newPath`, creates missing destination parents, and returns the target `EntryInfo` (including metadata).
- `remove`: calls `Remove`, implemented as `RemoveAll`, so directory removal is always recursive and has no `recursive` flag; symlinks and regular files can also be removed.
- `watchDir`: directory-only; `recursive` watches subdirectories; events are `create`, `write`, `remove`, `rename` and `chmod`, with `name` relative to the watched directory. `includeEntry` attaches `EntryInfo` when it can be stat-ed (may be missing for remove/rename-away), requiring envd 0.6.3+; network mounts (NFS/CIFS/SMB/FUSE) are rejected by default and require `allowNetworkMounts` (envd 0.6.4+), and their events may be unreliable or missing. Events are delivered asynchronously and may be delayed; the SDK sends a keepalive every 50 seconds, `timeoutMs` defaults to 60 seconds and `0` disables the timeout; long-lived streams need client reconnection. `WatchHandle.stop()` stops watching.
- `uploadUrl` / `downloadUrl`: generate pre-signed envd `/files` URLs; upload is a `multipart/form-data` POST and download is a GET. `useSignatureExpiration` sets the signature-expiry window (only on secured sandboxes), and `user` selects the accessing user; uploaded files are owned by that user.
- `compose` (REST only): concatenates regular files in `source_paths` in order into a temporary file, renames it into `destination`, and deletes the sources only after success. Rejects an empty source list, source equal to destination, missing sources (404), non-regular sources and disk-full writes (507); returns the destination `EntryInfo`.

### Additional information

- Default workdir is `/home/user`; relative paths resolve against the current `user`'s home. `user` also determines ownership of created entries; omitting it uses the sandbox's default user.
- envd's gRPC `EntryInfo` also includes an `is_symlink` flag and metadata map; the TypeScript SDK maps symlinks to `type: "symlink"` and provides `symlinkTargetType`.
- Custom metadata is stored in `user.e2b.*` xattrs; keys and values must be printable ASCII, keys are lowercased, and total size is bounded by the per-inode xattr budget (the HTTP upload API limits keys to 246 bytes and total metadata to 4096 bytes). HTTP uploads use `X-Metadata-<key>` headers; duplicate headers keep only the first value.
- `POST /files` supports multipart and `application/octet-stream` (the latter requires the `path` query parameter); `GET /files` supports gzip/Range/conditional requests.
- There is no filesystem API for search, find, replace, chmod/chown or remote-to-remote copy; use commands.
