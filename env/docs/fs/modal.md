# Modal

Modal's filesystem API is the `Sandbox.filesystem` namespace in the JS/Python/Go SDKs (Beta). The SDK implements these operations by running an in-sandbox filesystem helper through the sandbox exec path; no separate filesystem daemon, port or HTTP endpoint is documented.

```ts
type FileType = "file" | "directory" | "symlink";

type FileWatchEventType =
  | "Access"
  | "Create"
  | "Modify"
  | "Remove"
  | "Unknown";

interface FileInfo {
  readonly name: string;
  readonly path: string;
  readonly type: FileType;
  readonly size: number;
  /** Numeric mode bits. */
  readonly mode: number;
  /** String form of permissions. */
  readonly permissions: string;
  readonly owner: string;
  readonly group: string;
  /** Unix epoch seconds. */
  readonly modifiedTime: number;
  readonly symlinkTarget: string | null;
}

interface FileWatchEvent {
  readonly eventType: FileWatchEventType;
  readonly paths: string[];
}

interface SandboxFilesystem {
  readText(remotePath: string): Promise<string>;
  readBytes(remotePath: string): Promise<Uint8Array>;
  writeText(
    data: string,
    remotePath: string,
  ): Promise<void>;
  writeBytes(
    data: Uint8Array | ArrayBuffer | Buffer,
    remotePath: string,
  ): Promise<void>;
  copyFromLocal(localPath: string, remotePath: string): Promise<void>;
  copyToLocal(remotePath: string, localPath: string): Promise<void>;
  listFiles(remotePath: string): Promise<FileInfo[]>;
  stat(remotePath: string): Promise<FileInfo>;
  makeDirectory(
    remotePath: string,
    options?: { createParents?: boolean },
  ): Promise<void>;
  remove(
    remotePath: string,
    options?: { recursive?: boolean },
  ): Promise<void>;
  watch(
    remotePath: string,
    params?: {
      filter?: FileWatchEventType[];
      recursive?: boolean;
      timeoutMs?: number;
    },
  ): AsyncIterable<FileWatchEvent>;
}
```

### API semantics

- `readText`: reads an absolute-path file and returns a UTF-8 string; exceeding the read cap throws `SandboxFilesystemFileTooLargeError`.
- `readBytes`: reads raw bytes; exceeding the 5 GiB cap throws `SandboxFilesystemFileTooLargeError`. Read operations (including `copyToLocal`) are capped at 5,368,709,120 bytes (5 GiB).
- `writeText`: writes a UTF-8 string to an absolute-path file; note the argument order `(data, remotePath)`. Creates missing parents and overwrites existing files; writes have no size cap.
- `writeBytes`: writes binary data to an absolute-path file; note the argument order `(data, remotePath)`, and `data` must be `Uint8Array`, `ArrayBuffer` or `Buffer` (otherwise `TypeError`). Creates missing parents, overwrites existing files, and has no write size cap; there is no append and no exclusive-create mode.
- `copyFromLocal`: streams a local file into the sandbox; `remotePath` must be absolute. Creates missing parents and overwrites existing files; a missing/directory/unreadable local file raises a local error. `copyFromLocal` handles any size.
- `copyToLocal`: streams a sandbox file to local: creates local parent directories, writes a temporary file in the destination directory, then renames it to `localPath` on success. Remote reads are capped at 5 GiB and throw `SandboxFilesystemFileTooLargeError`; a directory `localPath` or insufficient write permission raises a local error.
- `listFiles`: lists one level of an absolute-path directory, sorted by name, returning `FileInfo[]`; non-recursive. Missing path, non-directory and permission denial raise `SandboxFilesystemNotFoundError`, `SandboxFilesystemNotADirectoryError` and `SandboxFilesystemPermissionError` respectively.
- `stat`: returns `FileInfo` for a file, directory or symlink; if the path is a symlink, describes the link itself rather than its target. A non-directory parent component or unsearchable path component raises the corresponding `SandboxFilesystem*` error.
- `makeDirectory`: creates a directory. With `createParents` default `true`, creates missing parents and is idempotent (succeeds if the directory exists); with `createParents: false`, the immediate parent must exist and the path must be absent, otherwise raises `SandboxFilesystemNotFoundError` or `SandboxFilesystemPathAlreadyExistsError`. Mounts that do not support it raise `InvalidError`.
- `remove`: removes a file or directory. With `recursive` default `false`, a directory is removed only if empty; non-empty raises `SandboxFilesystemDirectoryNotEmptyError`; `recursive: true` removes it recursively. Some mounts do not support recursive removal, including `CloudBucketMount`, and raise `InvalidError`.
- `watch`: watches a file or directory and returns an async iterable stream. For a directory, reports only direct entries unless `recursive: true`; for a file, reports events for that file; a symlink path is followed and event paths appear under the resolved target. An omitted `filter` allows all types; an empty array suppresses all events. Event types are `Access`, `Create`, `Modify`, `Remove`, `Unknown`; rename is reported as `Modify`, with `paths=[source, destination]` when both sides are within the watched scope, otherwise only the visible side. `timeoutMs` is truncated to whole seconds (the JS API takes milliseconds then truncates to seconds); omitting it watches indefinitely, and a timeout ends the iterator cleanly without throwing. Closing the iterator or terminating the sandbox also ends the stream. A filesystem that does not support watching raises `InvalidError`. Internally it recognizes Rust `Rename`/`RenameFrom`/`RenameTo` variants and folds them into `Modify`; unknown event types are dropped.

### Additional information

- All remote paths must be absolute; relative paths raise `InvalidError`. Writes and directory creation create missing parents, and writes overwrite existing files; there is no append or exclusive-create, so check existence with `stat` and catch `SandboxFilesystemNotFoundError`.
- Method set: `read_bytes`/`read_text`/`write_bytes`/`write_text`/`copy_from_local`/`copy_to_local`/`list_files`/`stat`/`make_directory`/`remove`/`watch` (Python naming); JS uses the corresponding camelCase names. There is no rename, remote copy, search/find/replace or permission-setting method.
- The legacy descriptor-oriented `Sandbox.open()` / `FileIO` API is deprecated and removed in newer SDKs; migrating to `sandbox.filesystem.*` requires absolute remote paths.
- Error hierarchy: `SandboxFilesystemNotFoundError`, `SandboxFilesystemNotADirectoryError`, `SandboxFilesystemIsADirectoryError`, `SandboxFilesystemFileTooLargeError`, `SandboxFilesystemDirectoryNotEmptyError`, `SandboxFilesystemPathAlreadyExistsError`, `SandboxFilesystemPermissionError`, `SandboxFilesystemError`, plus generic `InvalidError` when a mount does not support the operation.
- Volumes and `CloudBucketMount`s are visible through the same sandbox paths. Volume writes are committed in the background every few seconds and at termination (Volumes v2 also supports explicit `sync`), and may require `.reload_volumes()` to see other sandboxes' changes; `CloudBucketMount` does not support recursive remove/watch, and other mounts may have their own limitations.
