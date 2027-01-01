# AgentENV

AgentENV's `envd` runs inside the microVM on port 49983, reached through a reverse proxy with sandbox routing headers; secure sandboxes require `X-Access-Token`. AgentENV exposes an E2B-compatible API (official E2B SDK/CLI work) alongside the native `aenv` CLI. Its envd is an older E2B fork (0.5.15 is common in configuration); the vendored proto omits E2B's newer custom metadata map and `is_symlink` field.

```ts
type EnvdFileType =
  | "FILE_TYPE_UNSPECIFIED"
  | "FILE_TYPE_FILE"
  | "FILE_TYPE_DIRECTORY"
  | "FILE_TYPE_SYMLINK";

type EnvdEventType =
  | "EVENT_TYPE_UNSPECIFIED"
  | "EVENT_TYPE_CREATE"
  | "EVENT_TYPE_WRITE"
  | "EVENT_TYPE_REMOVE"
  | "EVENT_TYPE_RENAME"
  | "EVENT_TYPE_CHMOD";

type UploadData =
  | string
  | ArrayBuffer
  | Uint8Array
  | Blob
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

interface EnvdEntryInfo {
  name: string;
  type: EnvdFileType;
  path: string;
  size: number;
  mode: number;
  permissions: string;
  owner: string;
  group: string;
  modifiedTime?: { seconds: number; nanos: number };
  symlinkTarget?: string;
}

interface EnvdRequestOpts {
  /** Resolves relative paths and sets ownership of created entries. */
  user?: string;
  requestTimeoutMs?: number;
  signal?: AbortSignal;
}

interface EnvdFilesystemEvent {
  name: string;
  type: EnvdEventType;
  entry?: EnvdEntryInfo;
}

type WatchDirResponse =
  | { event: "start" }
  | { event: "filesystem"; value: EnvdFilesystemEvent }
  | { event: "keepalive" };

/** envd filesystem gRPC/ConnectRPC service (`Stat`, `MakeDir`, `Move`, ...). */
interface EnvdFilesystemRpc {
  stat(input: { path: string }, opts?: EnvdRequestOpts): Promise<EnvdEntryInfo>;
  makeDir(
    input: { path: string },
    opts?: EnvdRequestOpts,
  ): Promise<EnvdEntryInfo>;
  move(
    input: { source: string; destination: string },
    opts?: EnvdRequestOpts,
  ): Promise<EnvdEntryInfo>;
  listDir(
    input: { path: string; depth?: number },
    opts?: EnvdRequestOpts,
  ): Promise<EnvdEntryInfo[]>;
  remove(input: { path: string }, opts?: EnvdRequestOpts): Promise<void>;
  watchDir(
    input: { path: string; recursive?: boolean },
    opts?: EnvdRequestOpts,
  ): AsyncIterable<WatchDirResponse>;
  createWatcher(
    input: { path: string; recursive?: boolean },
    opts?: EnvdRequestOpts,
  ): Promise<{ watcherId: string }>;
  getWatcherEvents(
    input: { watcherId: string },
    opts?: EnvdRequestOpts,
  ): Promise<EnvdFilesystemEvent[]>;
  removeWatcher(
    input: { watcherId: string },
    opts?: EnvdRequestOpts,
  ): Promise<void>;
}

/** envd REST file surface. */
interface EnvdRestFiles {
  downloadFile(input: {
    path: string;
    username?: string;
    signature?: string;
    /** Unix timestamp in seconds. */
    signatureExpiration?: number;
  }): Promise<ReadableStream<Uint8Array>>;

  uploadFile(input: {
    path: string;
    data: UploadData;
    username?: string;
    contentType?: "multipart/form-data" | "application/octet-stream";
    signature?: string;
    signatureExpiration?: number;
  }): Promise<EnvdEntryInfo[]>;

  compose(input: {
    source_paths: string[];
    destination: string;
    username?: string;
  }): Promise<EnvdEntryInfo>;
}

/** `aenv upload` / `aenv download` CLI transfer surface. */
interface AenvCliFiles {
  upload(input: {
    sandboxId: string;
    localPath: string;
    remotePath: string;
    user?: string;
  }): Promise<void>;

  download(input: {
    sandboxId: string;
    remotePath: string;
    localPath?: string;
    user?: string;
    force?: boolean;
  }): Promise<void>;
}
```

### API semantics

- `EnvdRestFiles.downloadFile` (`GET /files`): downloads a file as a raw byte stream. `path` may be relative to the user's home; `username` selects the user for relative-path resolution and file access; `signature` and `signature_expiration` provide signed access. Documented responses include 400 (invalid path or path is a directory), 401 (invalid user), 404 (missing file), 406 (unsupported encoding) and 500 (internal error).
- `EnvdRestFiles.uploadFile` (`POST /files`): uploads one file; the body may be `multipart/form-data` or `application/octet-stream` (the latter requires the `path` query parameter). Creates parent directories and overwrites existing files; `username` resolves relative paths and sets the new file's ownership. Returns `EntryInfo[]`; documented responses include 400/401/500/507 (out of disk space).
- `EnvdRestFiles.compose` (`POST /files/compose`): zero-copy concatenates source files in `source_paths` order into a temporary destination, renames it to `destination`, and deletes the source files only after success; returns the destination `EntryInfo`. Rejects an empty source list, source equal to destination, invalid paths (400), unknown user (401), missing source (404), I/O errors (500) and disk-full writes (507).
- `stat`: calls envd `Stat` and returns one `EntryInfo` with name, type (file/directory/symlink), path, size, mode, permissions, owner, group, modifiedTime and symlinkTarget.
- `makeDir`: creates a directory and missing parents; an existing directory returns AlreadyExists (mapped to `false` by the compatible SDK); a non-directory target fails. Returns the created entry's `EntryInfo`.
- `move`: renames/moves `source` to `destination`, creates missing destination parents, and returns the destination `EntryInfo`.
- `listDir`: lists a directory with `depth` controlling recursion depth (default 1); does not follow symlinks. Returns `EnvdEntryInfo[]`.
- `remove`: calls envd `Remove` (the E2B-compatible implementation is `RemoveAll`), so directory removal is always recursive with no `recursive` flag.
- `watchDir`: opens a streaming watch on a directory with `recursive` controlling subdirectories; event types are create, write, remove, rename and chmod, carrying a relative name and optional `entry`. The response stream includes start, filesystem events and keepalive.
- `createWatcher` / `getWatcherEvents` / `removeWatcher`: the non-streaming/polling variant. `createWatcher` creates a watcher and returns `watcherId`; `getWatcherEvents` fetches an array of events for that watcher; `removeWatcher` deletes it.
- `aenv upload`: uploads a single file or directory, streaming files individually and creating missing remote directories. `--user` applies only to single files: resolves a relative remote path from that user's home and sets the uploaded file's owner; directory uploads require an absolute remote path and do not support `--user`. If the remote path ends in `/` or already exists as a directory, the local directory name is appended; otherwise the remote path becomes the new directory root. Hidden files and empty directories are copied; symlinks and special files are rejected. Host ownership/group, permissions (including executable bits), timestamps, ACLs, xattrs and hard links are not preserved.
- `aenv download`: downloads a file or directory. Omitting the local path uses the remote name in the current directory; an existing local directory or a trailing `/` appends the remote name; the local parent directory must already exist. Existing local directories are merged, unrelated files remain, and conflicting files require `--force`. Each file is written through a temporary file and moved into place only after success. Symlinks and special files are rejected; remote ownership/group, permissions (including executable bits), timestamps, ACLs, xattrs and hard links are not preserved. `--user` applies only to single files; directory downloads require an absolute remote path and do not support `--user`.

### Additional information

- envd is reached through the reverse proxy; routing headers are `x-agentenv-sandbox-id` and `x-agentenv-target-port` (E2B-compatible aliases `e2b-sandbox-id` / `e2b-sandbox-port` also work), with target port 49983. Secure sandbox envd ports require `X-Access-Token`; `X-API-Key` authenticates only the control plane and never grants data-plane access. `aenv` obtains and attaches the token automatically.
- The default user's home resolves relative paths; `username` affects both relative-path resolution and ownership of created entries, and upload `path` may be relative. Directory-level CLI transfers require absolute remote paths and do not apply `--user`.
- The CLI uses a 5-second connect timeout and aborts a transfer after 60 seconds without progress. No per-file total size limit is documented; transfers are bounded by sandbox storage.
- Persistent volumes and image drives mount at chosen paths: `aenv` supports `--volume`, `--image-mount` and `--image-mount-ro`; the E2B TypeScript SDK supports volume create/list/delete and volume mounts. Mounted files are accessed through the sandbox filesystem; the E2B SDK's direct volume content API is not supported.
- envd's file API has no search, find, replace or permission-setting/chmod API; use commands, or call compatible parts through the E2B SDK where compatible. The vendored envd proto omits E2B's `metadata` map and `is_symlink` flag, so `EntryInfo` has only the older fields above; symlinks are represented by `type` and `symlinkTarget`.
