# Agent Sandbox

Agent Sandbox is a Kubernetes-native sandbox controller. Its filesystem design has two layers: the Kubernetes resource layer provisions and retains storage, while the in-pod `sandboxd` daemon exposes the remote filesystem API. The repository also carries a legacy `python-runtime` HTTP API; SDKs select the runtime explicitly rather than auto-detecting it.

## Architecture

```text
Kubernetes control plane
  Sandbox / SandboxTemplate / SandboxClaim / SandboxWarmPool
  volumeClaimTemplates -> PersistentVolumeClaims -> Pod volumes

Sandbox Pod
  sandboxd (runtime daemon)
    gRPC :9090 -> ProcessService, FileWatcherService
    HTTP :8080 -> Filesystem & Runtime REST API
    --root-dir default /workspace
```

- `sandboxd` is the reference implementation of the KEP-539.2 runtime contract; other runtimes can implement the same versioned `process.v1` and `/v1` wire surfaces.
- Filesystem transfers use REST so file bodies are raw `application/octet-stream` bytes and any HTTP client works without generated stubs. Process streaming and file watching use gRPC streams.
- Both listeners bind to `--listen-host` (`0.0.0.0` by default). Clients reach them through the Pod IP, a Kubernetes Service, an SDK pod port-forward, or `sandbox-router`. Native gRPC calls through the router send `x-sandbox-id` and `x-sandbox-port: 9090` on every RPC.
- Filesystem operations and process working directories are confined to one sandbox root (`--root-dir`, default `/workspace`). `ProcessService` runs commands in the container hosting `sandboxd`, using that container's root filesystem. A shared volume shares files between containers, not binaries.
- `FileWatcherService` is optional for compatible runtimes. The legacy `python-runtime` does not serve it; SDKs report `ErrUnsupportedByRuntime` (Go), `RuntimeError` (Python), or `unimplemented` (TypeScript).

## Storage model

By default a sandbox uses the container root filesystem and loses data when the Pod terminates. Persistent storage is declared with `volumeClaimTemplates` in `SandboxTemplate` or `Sandbox`:

```yaml
spec:
  podTemplate:
    spec:
      containers:
      - name: sandbox-agent
        image: ubuntu:latest
        volumeMounts:
        - name: agent-data
          mountPath: /data
  volumeClaimTemplates:
  - metadata:
      name: agent-data
    spec:
      accessModes: [ReadWriteOnce]
      resources:
        requests:
          storage: 1Gi
```

- The Sandbox controller creates one PVC per template entry, named `<template-name>-<sandbox-name>`, and merges the PVC into the Pod spec. Template entries propagate from a `SandboxTemplate` through `SandboxClaim` or `SandboxWarmPool` to the individual `Sandbox`.
- `volumeClaimTemplates` is immutable on a `Sandbox` after creation. Semantics are StatefulSet-like: a recreated Pod reattaches the exact same PVC.
- A `StorageClass` is required. Without `storageClassName`, the cluster default is used; if none exists, PVCs stay `Pending`.
- Suspending a Sandbox deletes its Pod but retains the Sandbox object and PVCs. Resuming creates a new Pod and reattaches the PVCs. Processes, memory, and `emptyDir` volumes do not survive.
- `pending`/failed Pod handling: deleting a Pod causes the controller to recreate it while `operatingMode` is `Running`. A Pod stuck in `phase=Failed` is retained by default; set `failedPodPolicy: Recreate` to replace it while keeping the Sandbox and its PVCs.
- `persistentVolumeClaimRetentionPolicy.whenDeleted` defaults to `Delete`, so PVCs are garbage-collected with the Sandbox. `Retain` orphans them; a new Sandbox with the same name and template entry mounts the retained PVC instead of creating one.
- Mounts under the sandbox root (for example `/workspace/data`) are visible through the filesystem API. Files written through REST land in the mounted volume.
- The legacy `python-runtime` confines operations to `SANDBOX_BASE_DIR` (default `/app`) rather than `/workspace`.

## Wire types and SDK surface

The TypeScript SDK exposes the sandboxd surface through `sandbox.files` and `sandbox.watcher`:

```ts
type FileType = "file" | "directory";

interface FileEntry {
  name: string;
  size: number;
  type: FileType;
  modified_at: string; // UTC RFC 3339 with sub-second precision
  mode?: string; // octal, e.g. "0644"
}

interface DirectoryListing {
  path: string;
  entries: FileEntry[];
}

interface APIError {
  code:
    | "INVALID_ARGUMENT"
    | "PERMISSION_DENIED"
    | "NOT_FOUND"
    | "CONFLICT"
    | "RESOURCE_EXHAUSTED"
    | "UNAUTHENTICATED"
    | "UNAVAILABLE"
    | "INTERNAL";
  message: string;
}

interface SandboxFilesApi {
  read(path: string, opts?: FileCallOptions): Promise<Uint8Array>;
  readStream(
    path: string,
    opts?: FileCallOptions,
  ): Promise<ReadableStream<Uint8Array>>;
  write(
    path: string,
    content: string | Uint8Array,
    opts?: WriteOptions,
  ): Promise<void>;
  writeStream(
    path: string,
    content: ReadableStream<Uint8Array>,
    opts?: WriteOptions,
  ): Promise<void>;
  stat(path: string, opts?: FileCallOptions): Promise<FileEntry>;
  exists(path: string, opts?: FileCallOptions): Promise<boolean>;
  list(path: string, opts?: ListOptions): Promise<DirectoryListing>;
  delete(path: string, opts?: DeleteOptions): Promise<void>;
  mkdir(path: string, opts?: MkdirOptions): Promise<void>;
  move(
    source: string,
    destination: string,
    opts?: MoveCopyOptions,
  ): Promise<void>;
  copy(
    source: string,
    destination: string,
    opts?: MoveCopyOptions,
  ): Promise<void>;
  extract(
    path: string,
    archive: ReadableStream<Uint8Array>,
    opts?: FileCallOptions,
  ): Promise<void>;
}

interface WriteOptions extends FileCallOptions {
  mode?: string; // ^0[0-7]{3}$
  append?: boolean;
  createOnly?: boolean;
}

interface ListOptions extends FileCallOptions {
  recursive?: boolean;
  maxDepth?: number;
}

interface DeleteOptions extends FileCallOptions {
  recursive?: boolean;
}

interface MkdirOptions extends FileCallOptions {
  parents?: boolean;
}

interface MoveCopyOptions extends FileCallOptions {
  overwrite?: boolean;
}

interface FileCallOptions {
  timeoutMs?: number; // default 60000 in the TypeScript SDK
  signal?: AbortSignal;
}
```

## REST API

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/v1/files/{path}` | File: raw `application/octet-stream`. Directory: JSON `DirectoryListing`. `stat=true`: one `FileEntry`. `type=file\|directory`: `409` if the other kind. `recursive=true` and `max_depth=N` control directory descent. |
| `HEAD` | `/v1/files/{path}` | Existence/metadata probe with the same status and metadata headers as `GET`, without the body. |
| `PUT` | `/v1/files/{path}` | Write file (atomic unless `append=true`), create directory (`type=directory`), or extract a tar archive (`extract=tar`). Accepts `application/octet-stream` or `multipart/form-data` (`file` part). |
| `DELETE` | `/v1/files/{path}` | Remove file or directory; `recursive=true` for `rm -rf` behavior. Final symlink is removed itself, not followed. |
| `POST` | `/v1/files/{path}:move` | Rename or move to required `destination` query path. |
| `POST` | `/v1/files/{path}:copy` | Copy to required `destination` query path. |
| `GET` | `/v1/health` | `200 {"status":"ok"}` or `503` during shutdown; no auth token required. |
| `GET` | `/v1/metadata` | Environment variables matching `--metadata-env-prefix` (default `SANDBOX_`) minus credential-like names. |

The filesystem API has no search/grep, find, replace, chmod, or chown operation; permission bits are set only through `PUT` (`mode`, directory creation, or archive extraction), and search or permission changes use the process API as a fallback. Symlinks can be extracted from tar archives but there is no dedicated symlink creation API.

### Read, stat and list

- File reads stream through `http.ServeContent`: files are not buffered server-side, and `HEAD`, `Content-Length`, and `Range` requests work. Named pipes, devices, and other special files fail with `400`.
- `stat=true` returns a single `FileEntry` whose `name` is the requested basename (`/` for the sandbox root), and follows symlinks within the sandbox root. It returns filesystem-reported `size` and octal `mode` without reading the file or walking a directory, even with `recursive=true`.
- Directory listing entries are returned in name order. `recursive=true` includes nested entries whose names are paths relative to the listed directory; `max_depth` must be a positive integer (1 lists direct children). Symlinks to directories are listed but not entered. A subdirectory that cannot be read is listed without its contents. Broken or root-escaping symlinks are omitted.
- `type=file` or `type=directory` turns a kind mismatch into `409` instead of returning the other representation.

### Write, mkdir and extract

- Plain `PUT` writes atomically using a temporary file plus rename, creates missing parent directories automatically, and returns `204`.
- `mode` must match `^0[0-7]{3}$`. Default is `0644` for new files and `0755` for directories/`extract`. Replacing an existing file preserves its permission bits when `mode` is omitted. `append=true` applies `mode` only when it creates the file.
- `If-None-Match: *` creates the file only if the path does not exist; an existing path (file or directory) returns `412`. Other values are rejected with `400`. It needs hard-link support and fails on volumes without it, such as GCS FUSE.
- `append=true` writes in place: reads can see a partial append, concurrent appends can interleave, and a retried append duplicates the body. It cannot be combined with `createOnly`.
- `type=directory` ignores the body, succeeds when the directory already exists, and creates missing parents only with `parents=true`. It cannot be combined with `append=true` or `If-None-Match`.
- `extract=tar` accepts a tar archive, optionally gzipped, and unpacks it into the directory at `path` (creating the directory and parents). Existing files are replaced, directories are merged, regular files/directories/symlinks keep their permission bits; hard links, devices, and other entry types fail with `400`. An entry path leaving the target fails with `403`; a type conflict with an existing path fails with `409`. A symlink target is stored as given, so it may point outside the extraction directory; only later API requests are confined to the sandbox root. More than 100,000 entries or 1 GiB of file data fails with `413` before the crossing entry is written. Extraction is not atomic: a failure leaves earlier entries in place.

### Delete, move and copy

- `DELETE` removes a file or directory; deleting a non-empty directory without `recursive=true` returns `409`. A symlink as the final component is removed itself. Deleting the sandbox root requires `recursive=true` and clears its contents rather than removing the root mount; deleting `/` when `--root-dir=/` is refused with `403`.
- `:move` and `:copy` require a non-empty `destination`, create missing destination parents, and return `409` if the destination exists unless `overwrite=true`. `overwrite=true` replaces a file with a file only; directories are never replaced. A directory cannot be moved or copied into itself.
- `:move` uses one `rename` per move; across filesystems it copies and then removes the source, so both paths are briefly absent. A symlink in the final component of either path is not followed; it is moved or recreated as a link. Symlinks in parent directories are followed within the sandbox root.
- `:copy` copies directories recursively, keeps file mode bits, and copies symlinks inside a directory as links. Each copied file or directory is published atomically, so a failed copy leaves no partial destination.
- Special files (FIFOs, devices, sockets) fail with `400` on transfer.

## File watching

The watcher is gRPC service `watcher.v1.FileWatcherService` on `:9090`:

```ts
type FileEventType =
  | "create"
  | "write"
  | "remove"
  | "rename"
  | "chmod"
  | "error";

interface FileEvent {
  type: FileEventType;
  path: string; // sandbox-relative; for rename, the old source path
  error: string; // non-empty only for error events
}

interface WatcherApi {
  watchDir(input: {
    path: string; // must resolve to a directory
    recursive?: boolean;
  }): AsyncIterable<FileEvent>;
}
```

- Events are batched in ~250 ms windows and flushed in order; individual events are not merged.
- `rename` carries the old path. When the new path lands inside the watched tree, it arrives as a separate `create` event. Clients reconstruct renames by pairing the two.
- Each event path is re-validated against the sandbox root on delivery to prevent symlink-swap escapes; escaping events are dropped.
- Terminal conditions (watched directory removed, unrecoverable watcher error) are sent as a final `error` event before the stream closes cleanly. Non-fatal problems (kernel event overflow, subdirectories that could not be watched in recursive mode) are `error` events mid-stream and the watch continues.
- Recursive mode watches existing subdirectories and automatically adds new ones created during the watch, dropping removed ones.
- At most 64 concurrent `WatchDir` streams are allowed per `sandboxd` process; further calls fail with `RESOURCE_EXHAUSTED` to protect the pod's inotify budget.
- Errors before the watch starts surface as gRPC status codes: `NOT_FOUND` for a missing path, `PERMISSION_DENIED` for an escaping path or denied access, `INVALID_ARGUMENT` for a non-directory or invalid path. SDKs: Go returns `ErrUnsupportedByRuntime` on the legacy runtime and delivers startup errors as a terminal `FileEvent`; Python raises `RuntimeError` during iteration; TypeScript rejects on first iteration with a `SandboxdRpcError`.
- There is no REST watch endpoint and the legacy `python-runtime` has none.

## Path rules and security

- The server resolves every path with a symlink-aware sanitizer: it cleans the path, evaluates symlinks, and rejects the path unless the resolved target is the sandbox root or strictly inside it. For paths that do not exist yet (a write or mkdir target), symlinks are evaluated on the nearest existing ancestor and the remaining suffix is reattached lexically. This blocks symlink-parent escapes.
- A final symlink is resolved for read, stat, and listing (within the root). For delete, move, and copy the final component is handled as an entry (`SanitizeEntryPath`), so the link itself is acted on rather than its target. Parent directories are still resolved and confined.
- The TypeScript SDK accepts only sandbox-root-relative POSIX paths and rejects absolute paths, `..` segments, and NUL/control characters before sending any request. The Go and Python SDKs preserve a leading `/` for sandboxd so an absolute path under the root is not joined under the root twice; the server accepts both forms. Paths containing a NUL byte, exceeding filesystem limits, or looping through symlinks return `400 INVALID_ARGUMENT`.
- Authentication: by default `sandboxd` does not terminate TLS and does not authenticate clients. `--auth-token-sha256` or `--auth-token-file` enables a bearer token check on REST and gRPC; every request except `GET /v1/health` needs `Authorization: Bearer <token>` or `X-Sandboxd-Token: <token>`, otherwise `401 UNAUTHENTICATED`. The router strips `Authorization` before forwarding, so clients behind it use `X-Sandboxd-Token`. Only the SHA-256 digest is held in configuration.
- Network containment comes from pod isolation and NetworkPolicy, not loopback binding. `--listen-host=127.0.0.1` restricts access to loopback for local development.
- `/v1/metadata` serves only names matching `--metadata-env-prefix` and always withholds names containing credential markers (`TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `CRED`, `KEY`, `AUTH`, `BEARER`, `PRIVATE`, `CERT`). Never place orchestrator credentials or cloud IAM keys in the sandbox environment.
- Path confinement covers the files API and process `cwd`; it does not isolate a command's process tree, filesystem, or network access. That is provided by `runtimeClassName` (gVisor/Kata), `securityContext`, volumes, NetworkPolicy, and RBAC.

## Limits and errors

Server-side limits:

| Resource | Limit |
|---|---|
| Recursive directory listing | 10,000 entries; exceeding returns `400 INVALID_ARGUMENT` |
| `max_depth` | Positive integer; unbounded when omitted |
| Tar extraction | 100,000 entries or 1 GiB of file data; exceeding returns `413` |
| Event watch batching | ~250 ms window |
| Concurrent `WatchDir` streams | 64 per `sandboxd` process; excess returns `RESOURCE_EXHAUSTED` |
| HTTP request body | Not capped by `sandboxd` itself; transfers are unbounded so large files can stream |

Client-side limits:

- Go defaults `MaxUploadSize` and `MaxDownloadSize` to 256 MiB each; both are configurable positive values.
- TypeScript defaults `sandboxd.maxUploadSize` and `sandboxd.maxDownloadSize` to 256 MiB each; both are configurable and enforced incrementally on streams.
- Python `SandboxFileConfig.max_download_size` defaults to `None` (unlimited). `read_to()` also accepts a per-call `max_bytes`; the smaller limit wins. `read()` returns all bytes or raises `SandboxResponseTooLargeError` without partial content.
- Buffered writes hold the whole payload in memory; streaming (`WriteReader` in Go, `writeStream` in TypeScript, binary file objects in Python) sends in chunks and disables retry when the body cannot be replayed. Neither SDK retries automatically.

REST error mapping:

| Status | Code | Causes |
|---|---|---|
| `400` | `INVALID_ARGUMENT` | Invalid query/parameter, NUL in path, path too long, symlink loop, special file, invalid tar entry type |
| `401` | `UNAUTHENTICATED` | Missing/invalid bearer token when auth is configured |
| `403` | `PERMISSION_DENIED` | Path traversal outside root, filesystem permission denied, read-only filesystem, refusing to delete `/` |
| `404` | `NOT_FOUND` | Path or parent does not exist, `ENOTDIR`, unknown `:action` |
| `409` | `CONFLICT` | Non-empty directory without `recursive`, path kind mismatch, destination exists, path in use (mount point or running executable) |
| `412` | — | `If-None-Match: *` and path exists |
| `413` | — | Tar extraction exceeds entry or byte cap |
| `507` | `RESOURCE_EXHAUSTED` | Filesystem full, quota exhausted, file size limit reached |
| `503` | `UNAVAILABLE` | `/v1/health` during graceful shutdown |
| `500` | `INTERNAL` | Other filesystem errors; clients may retry |

## Concurrency semantics

Requests execute in parallel with no server-side serialization:

- **Write vs. read**: a successful read sees either the complete previous file or the complete new file, never partial content. A read racing a rename or delete may fail.
- **Write vs. delete**: either operation may fail depending on ordering; a recursive delete can remove a writer's temporary file or parent directory before its rename.
- **Delete vs. read**: a download that already opened the file can finish after the path is deleted.
- **Concurrent writes to one path**: each successful rename is atomic; the last successful rename determines final contents.
- **Create-only writes**: when several race to create one path, exactly one succeeds and the rest get `412`.
- **Appends**: not atomic; reads can see partial appends and concurrent appends can interleave; retrying duplicates the body.
- **Move and copy**: move uses one `rename` (cross-filesystem move copies then removes); copy publishes each file/directory atomically. Destination existence checks are not atomic with the operation, so a concurrent writer can win the race.
- **Extraction**: each file is written atomically, but the archive as a whole is not; an error leaves entries written so far.
- There is no cross-request transaction or compare-and-swap; agents needing ordering on shared paths must layer it themselves.

## Legacy python-runtime compatibility

The legacy runtime is an in-pod FastAPI HTTP server on port 8888, confined to `SANDBOX_BASE_DIR` (default `/app`). It exposes an unversioned API:

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/upload` | Multipart upload; the multipart `filename` is used as a relative destination path. Parent directories are created. |
| `GET` | `/download/{path}` | Download a file, returning `404` for missing or non-file paths. |
| `GET` | `/list/{path}` | List one directory level as `{name, size, type, mod_time}` entries (`mod_time` is a POSIX float timestamp). |
| `GET` | `/exists/{path}` | Return `{"path", "exists"}` for a path. |

- URLs must encode the relative path once (`%2F` or `/` both work); a literal `%2F` in a name must be sent as `%252F`.
- The legacy API has no delete, mkdir, move, copy, stat, recursive listing, append, create-only, extract, watch, mode/permission update, search, or replace. Python and Go raise `NotImplementedError`/`ErrUnsupportedByRuntime` for sandboxd-only operations; the TypeScript SDK supports only sandboxd-compatible runtimes.
- `FileEntry` from legacy has `mod_time` (float POSIX timestamp) and no `mode`; the SDKs normalize both wire formats into one model.
- Python and Go SDKs support both runtimes and select one explicitly through connection config (`Sandboxd*ConnectionConfig` in Python, `Runtime: sandbox.RuntimeSandboxd` in Go). Runtime endpoints are not auto-detected from environment variables; `SANDBOXD_REST_ADDR` and `SANDBOXD_GRPC_ADDR` are only an application convention.
- Both Python clients also expose `read_to()` streaming downloads into a caller-owned writable, while the legacy runtime raises `NotImplementedError` for sandboxd-only methods.

## References

- `packages/sandboxd/USER_GUIDE.md` — runtime architecture, API summary, concurrency, security, auth
- `packages/sandboxd/spec/filesystem/v1/filesystem.yaml` — OpenAPI contract for `/v1/files`, `/v1/health`, `/v1/metadata`
- `packages/sandboxd/spec/watcher/v1/watcher.proto` — `FileWatcherService` contract
- `packages/sandboxd/pkg/server/filesystem.go`, `watcher.go`, `pkg/pathutil/sandbox.go` — reference implementation and path confinement
- `clients/typescript/agentic-sandbox-client/`, `clients/python/agentic-sandbox-client/`, `clients/go/sandbox/` — SDK surfaces and runtime selection
- `api/v1beta1/sandbox_types.go`, `site/content/docs/volumes/`, `site/content/docs/sandbox/lifecycle/` — PVC provisioning, suspension and retention
- `docs/keps/539.2-runtime-standardization/README.md` — rationale for the hybrid REST/gRPC runtime protocol
