# Archil

Archil does not provide one general-purpose sandbox file API; it splits file access into three layers: `sandbox.files` supports only upload/download; the disk object API (SDK and S3-compatible interface) addresses files by key; a FUSE mount provides full POSIX semantics.

```ts
type SandboxFileSource =
  | Uint8Array
  | ArrayBuffer
  | Blob
  | AsyncIterable<Uint8Array>
  | ReadableStream<Uint8Array>;

type SandboxFileWriter = (chunk: Uint8Array) => void | Promise<void>;

interface SandboxFiles {
  uploadFile(
    source: SandboxFileSource,
    remotePath: string,
    options?: { mode?: number },
  ): Promise<void>;
  downloadFile(
    remotePath: string,
    write: SandboxFileWriter,
  ): Promise<void>;
}

type DiskObjectBody = string | Uint8Array | ArrayBuffer;

interface PosixCreateAttrs {
  mode?: number;
  uid?: number;
  gid?: number;
}

interface PutObjectOptions extends PosixCreateAttrs {
  contentType?: string;
  multipartThreshold?: number;
  partSize?: number;
  concurrency?: number;
}

interface AppendObjectOptions extends PosixCreateAttrs {
  contentType?: string;
}

interface PutObjectResult {
  etag?: string;
}

interface ObjectMetadata {
  size: number;
  etag?: string;
  contentType?: string;
  lastModified?: Date;
}

interface DeleteObjectsOptions {
  quiet?: boolean;
}

interface DeleteObjectsError {
  key: string;
  code?: string;
  message?: string;
}

interface DeleteObjectsResult {
  deleted: string[];
  errors: DeleteObjectsError[];
}

interface S3Object {
  key: string;
  size: number;
  etag?: string;
  lastModified?: Date;
}

interface ListObjectsOptions {
  recursive?: boolean;
  singlePage?: boolean;
  limit?: number;
  continuationToken?: string;
  startAfter?: string;
}

interface ListObjectsResult {
  objects: S3Object[];
  commonPrefixes: string[];
  isTruncated: boolean;
  nextContinuationToken?: string;
  keyCount: number;
  prefix?: string;
}

interface ShareUrlOptions {
  /** Seconds; positive integer up to 604800. Default 86400. */
  expiresIn?: number;
}

interface ShareUrlResult {
  url: string;
  expiresIn: number;
}

interface GrepOptions {
  directory: string;
  pattern: string;
  recursive?: boolean;
  maxDurationSeconds?: number;
  concurrency?: number;
  maxResults?: number;
  ignoreCase?: boolean;
  multiline?: boolean;
  globs?: string[];
  types?: string[];
  typesNot?: string[];
  contextBefore?: number;
  contextAfter?: number;
}

type GrepStoppedReason =
  | "completed"
  | "max_results"
  | "deadline"
  | "incomplete"
  | "list_failed";

interface GrepMatch {
  file: string;
  line: number;
  text: string;
  endLine?: number;
}

interface GrepGroupLine {
  line: number;
  text: string;
  match: boolean;
}

interface GrepGroup {
  file: string;
  lines: GrepGroupLine[];
}

interface GrepResult {
  matches: GrepMatch[];
  groups?: GrepGroup[];
  stoppedReason: GrepStoppedReason;
  filesScanned: number;
  containersDispatched: number;
  computeSecondsUsed: number;
  durationMs: number;
  listingMs: number;
  grepMs: number;
}

interface MultipartUpload {
  uploadId: string;
  key: string;
  bucket: string;
}

interface UploadPart {
  partNumber: number;
  etag: string;
}

interface CompletedMultipartUpload {
  etag?: string;
  location?: string;
  bucket?: string;
  key?: string;
}

interface PartInfo {
  partNumber: number;
  etag?: string;
  size: number;
  lastModified?: Date;
}

interface PartListing {
  bucket?: string;
  key?: string;
  uploadId?: string;
  parts: PartInfo[];
  isTruncated: boolean;
  partNumberMarker: number;
  nextPartNumberMarker?: number;
  maxParts: number;
}

interface ListPartsOptions {
  maxParts?: number;
  partNumberMarker?: number;
}

interface MultipartUploadSummary {
  key: string;
  uploadId: string;
  initiated?: Date;
}

interface ListMultipartUploadsOptions {
  prefix?: string;
  delimiter?: string;
  keyMarker?: string;
  uploadIdMarker?: string;
  maxUploads?: number;
}

interface MultipartUploadListing {
  bucket?: string;
  uploads: MultipartUploadSummary[];
  commonPrefixes: string[];
  isTruncated: boolean;
  keyMarker?: string;
  uploadIdMarker?: string;
  nextKeyMarker?: string;
  nextUploadIdMarker?: string;
  prefix?: string;
  delimiter?: string;
  maxUploads?: number;
}

interface DiskMultipart {
  create(
    key: string,
    contentType?: string,
    attrs?: PosixCreateAttrs,
  ): Promise<MultipartUpload>;
  uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: DiskObjectBody,
  ): Promise<UploadPart>;
  complete(
    key: string,
    uploadId: string,
    parts: UploadPart[],
  ): Promise<CompletedMultipartUpload>;
  abort(key: string, uploadId: string): Promise<void>;
  listParts(
    key: string,
    uploadId: string,
    opts?: ListPartsOptions,
  ): Promise<PartListing>;
  listUploads(
    opts?: ListMultipartUploadsOptions,
  ): Promise<MultipartUploadListing>;
}

interface ArchilDiskObjectApi {
  /** Throws ArchilS3Error 404 NoSuchKey when absent. */
  getObject(key: string): Promise<Uint8Array>;
  putObject(
    key: string,
    body: DiskObjectBody,
    options?: string | PutObjectOptions,
  ): Promise<PutObjectResult>;
  /** Returns null when the key is missing. */
  headObject(key: string): Promise<ObjectMetadata | null>;
  objectExists(key: string): Promise<boolean>;
  /** Idempotent: deleting a missing key succeeds. */
  deleteObject(key: string): Promise<void>;
  appendObject(
    key: string,
    body: DiskObjectBody,
    options?: string | AppendObjectOptions,
  ): Promise<PutObjectResult>;
  deleteObjects(
    keys: string[],
    opts?: DeleteObjectsOptions,
  ): Promise<DeleteObjectsResult>;
  listObjects(
    prefix?: string,
    opts?: ListObjectsOptions,
  ): Promise<ListObjectsResult>;
  listObjectsPages(
    prefix?: string,
    opts?: ListObjectsOptions,
  ): AsyncGenerator<ListObjectsResult>;
  share(key: string, opts?: ShareUrlOptions): Promise<ShareUrlResult>;
  grep(opts: GrepOptions): Promise<GrepResult>;
  readonly multipart: DiskMultipart;
}
```

### API semantics

- `SandboxFiles.uploadFile`: uploads bytes, a `Blob` or a stream to a sandbox path; creates parent directories and replaces the existing file in one step, with optional `mode`. TypeScript accepts in-memory data or streams; the Python version accepts a local file path. Failures raise `SandboxFileTransferError`.
- `SandboxFiles.downloadFile`: streams a sandbox file to the `write(chunk)` callback; TypeScript invokes the callback per chunk, while Python writes to a local path. Failures raise `SandboxFileTransferError`. This API has no list, stat, delete, rename, mkdir or watch.
- `getObject`: reads the full object bytes by disk-relative key; missing raises `ArchilS3Error` (404, `NoSuchKey`). The S3 path supports HTTP `Range`, while the SDK's `getObject` returns the full contents.
- `putObject`: creates or overwrites an object; `body` may be a string, bytes or `ArrayBuffer`; `options` may be a content-type string or an object. Default content type is `application/octet-stream`. Bodies at or below `multipartThreshold` (defaults to `partSize`, 16 MiB) use a single PutObject; larger bodies automatically use multipart, split by `partSize` (minimum 5 MiB) and uploaded with `concurrency` (default 4) in parallel; a failed part aborts the upload so nothing is left half-staged. Returns the server-assigned `etag`. Supports `mode`/`uid`/`gid`; files default to `root:root 0644`, directory markers to `root:root 0755`; a key ending in `/` creates a directory marker; missing parent directories inherit the write's `uid`/`gid` with mode `0755`, while existing directories keep their owner/mode.
- `headObject`: fetches `size`, `etag`, `contentType`, `lastModified` via S3 HeadObject, returning `null` when missing; `objectExists` maps 404 to `false`.
- `deleteObject`: deletes via S3 DeleteObject; deleting a missing key succeeds (idempotent).
- `appendObject`: appends bytes via the PutObject append extension, creating the object if absent; each call may append at most 1 MiB (larger returns `EntityTooLarge`). `contentType` and `mode`/`uid`/`gid` apply only to newly created objects. Appends are not idempotent, so the SDK does not auto-retry; after a transient failure, confirm the object's size before manually retrying.
- `deleteObjects`: batch deletion; the server caps one request at 1,000 keys, and the SDK splits and merges results automatically. With `quiet=true` the server omits the success list, leaving `deleted` empty; per-key failures go into `errors`. Missing keys still count as deleted.
- `listObjects`: lists objects and common prefixes under a prefix; by default one level (`objects` + `commonPrefixes`), or with `recursive: true` all keys under the subtree flat. Auto-paginates through continuation tokens by default; `limit` caps the total objects; `singlePage: true` fetches one page and returns `isTruncated`/`nextContinuationToken`; `continuationToken` or `startAfter` continues listing.
- `listObjectsPages`: lazy async generator yielding `ListObjectsResult` page by page without materializing the entire listing; `limit`/`singlePage` are ignored by this method.
- `share`: creates a signed temporary download URL for one key that requires no authentication; defaults to 24 hours, with `expiresIn` a positive integer up to 604,800 seconds (7 days); supports HTTP `Range`.
- `grep`: runs a parallel ripgrep-syntax regex search in a disk directory without downloading files. `directory` is relative to the disk root; empty string or `/` means root. `recursive` defaults to false; `maxDurationSeconds` defaults to 30 (max 30); `concurrency` defaults to 50 (clamped by control-plane capacity); `maxResults` defaults to 1,000 (max 10,000); supports `ignoreCase`, `multiline`, `globs`, `types`/`typesNot`, `contextBefore`/`contextAfter` (0–10). Returns `matches`, plus `groups` when context is requested; `stoppedReason` distinguishes `completed`, `max_results`, `deadline`, `incomplete` and `list_failed`. When stopping early, matches are a sample of whichever workers reported first, not the lexicographically first N. A search returns at most 32 MiB of match and context text, truncates each line at 512 KiB, and caps worker output at 4 MiB (exceeding leads to `incomplete`).
- `multipart.create/uploadPart/complete/abort/listParts/listUploads`: manually drive the S3 multipart lifecycle. `complete` is not auto-retried (gateway completion is non-idempotent); after a transient failure confirm the object is not already present. `abort` succeeds for an upload that no longer exists. Every part except the last must be at least 5 MiB, and partNumber ranges 1 to 10,000.
- `exec` (on the object API): runs commands in a Firecracker microVM with the disk mounted; like the SDK and mount clients, it can inspect paths from outside the sandbox, but it is a process-execution channel rather than a standalone file API.

### Additional information

- A key is a file path relative to the disk root without a leading `/`; for example `reports/2026-01/data.json` maps to `/mnt/archil/reports/2026-01/data.json` when mounted. Disks synchronized to a data source (such as S3) are capped by the data source's key limit (1,024 bytes for S3, including prefix) and require UTF-8 names.
- Default POSIX attributes for the object API and S3: files `root:root 0644`, directory markers `root:root 0755`; writes can override with `uid`/`gid`/`mode`. Symlinks, FIFOs, sockets and device nodes appear in listings as zero-byte objects and can be deleted, but Get/Head/Copy return 501; use a mount to read/write them.
- S3-compatible API: only `ListObjectsV2` is implemented, with at most 1,000 keys per page, `/` as the only accepted delimiter, and path-style addressing required; a single `PutObject` is capped at 5 GiB, multipart allows at most 10,000 parts and reaches 5 TiB; reads support `Range`; conditional support is limited to `If-Match` on reads and `If-None-Match: *` on writes, with other conditional headers returning 501.
- A sandbox has two filesystems: an ext4 root filesystem backed by a sandbox-owned copy-on-write Archil disk, reachable from outside only by running commands in the sandbox; and additional Archil disks mounted with FUSE at chosen paths, which persist across stop/start/pause/resume, are shared by forks, and are accessible from other sandboxes, serverless execution, `archil mount`, the SDKs and the S3 API.
- A FUSE mount provides full POSIX semantics: random reads and writes, appends, symlinks, hard links, atomic renames including directories, `flock`/`fcntl` locks, unlink-after-open, modes, ownership, and extended attributes with `--enable-xattrs`. File ACLs and `renameat2` flags (`RENAME_NOREPLACE`, `RENAME_EXCHANGE`, `RENAME_WHITEOUT`) are not supported, and a disk cannot be an OverlayFS upper directory.
- Limits: managed disks allow files up to 1 PiB; data-source disks cap files at 5 TiB. One disk supports up to 5,000 connected clients, with exclusive, read-only, conditional and shared/checkout mount modes; write throughput is capped at 1 GB/s per disk. Mounted writes are buffered until close or `fsync`; client caches can briefly lag the strongly consistent disk until refreshed or invalidated.
- There is no remote watch API; use commands or a client mount for watching. `disk.exec` runs a command in a Firecracker microVM with the disk mounted, and file inspection outside `sandbox.files` is also possible through `exec`, the SDKs or mount clients. `Workspace` implements the same `FileSystem` interface; with multiple disks, the first key segment is the mount name (e.g. `data/reports/q1.csv`), and `listObjects`/`grep` fan out across every disk when the key/prefix does not name one.
