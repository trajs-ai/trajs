# Boat

Boat exposes file operations through a REST API; its TypeScript/Python SDKs and CLI largely wrap endpoints one-to-one. The types below follow the official OpenAPI and TypeScript SDK call shapes.

```ts
type BoatEncoding = "utf8" | "base64";

interface BoatErrorEnvelope {
  ok: false;
  type: "sandbox.error";
  status: number;
  code: string;
  message: string;
  error: {
    code: string;
    message: string;
    status: number;
    details?: Record<string, unknown>;
  };
  requestId: string;
}

type BoatSuccess<T extends string> = {
  ok: true;
  type: T;
  success?: boolean;
};

interface BoatFileEntry {
  name: string;
  /** Absolute path on the sandbox. */
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  /** Octal permission bits, e.g. "0644". */
  mode: string;
  /** RFC 3339 timestamp. */
  modifiedAt: string;
}

interface BoatFilesApi {
  readFile(input: {
    sandboxId: string;
    /** Absolute, or relative to /home/user; must resolve under /home/user or /tmp. */
    path: string;
    encoding?: BoatEncoding;
  }): Promise<
    BoatSuccess<"file.read"> & {
      success: boolean;
      path: string;
      encoding: BoatEncoding;
      size: number;
      content: string;
    }
  >;

  writeFile(input: {
    sandboxId: string;
    path: string;
    content: string;
    encoding?: BoatEncoding;
  }): Promise<
    BoatSuccess<"file.written"> & {
      success: boolean;
      path: string;
      encoding: BoatEncoding;
      size: number;
    }
  >;

  deleteFile(input: {
    sandboxId: string;
    path: string;
    recursive?: boolean;
  }): Promise<BoatSuccess<"file.deleted"> & { path: string }>;

  listFiles(input: {
    sandboxId: string;
    path?: string;
  }): Promise<
    BoatSuccess<"file.list"> & {
      path: string;
      files: BoatFileEntry[];
      truncated: boolean;
    }
  >;

  getFileInfo(input: {
    sandboxId: string;
    path: string;
  }): Promise<BoatSuccess<"file.info"> & BoatFileEntry>;

  createFolder(input: {
    sandboxId: string;
    path: string;
    mode?: string;
  }): Promise<BoatSuccess<"folder.created"> & BoatFileEntry>;

  moveFile(input: {
    sandboxId: string;
    source: string;
    destination: string;
    overwrite?: boolean;
  }): Promise<
    BoatSuccess<"file.moved"> & {
      path: string;
      destination: string;
    }
  >;

  setFilePermissions(input: {
    sandboxId: string;
    path: string;
    mode: string;
  }): Promise<BoatSuccess<"file.permissions_set"> & BoatFileEntry>;

  searchFiles(input: {
    sandboxId: string;
    path?: string;
    pattern: string;
  }): Promise<
    BoatSuccess<"file.search"> & {
      files: string[];
      truncated: boolean;
      errors?: string[];
    }
  >;

  findInFiles(input: {
    sandboxId: string;
    path?: string;
    pattern: string;
    regex?: boolean;
  }): Promise<
    BoatSuccess<"file.find"> & {
      matches: Array<{ file: string; line: number; content: string }>;
      truncated: boolean;
      errors?: string[];
    }
  >;

  replaceInFiles(input: {
    sandboxId: string;
    paths: string[];
    pattern: string;
    newValue: string;
  }): Promise<
    BoatSuccess<"file.replaced"> & {
      results: Array<{
        file: string;
        success: boolean;
        replacements?: number;
        error?: string;
      }>;
    }
  >;

  createDownloadUrl(input: {
    sandboxId: string;
    path: string;
    ttlSeconds?: number;
  }): Promise<
    BoatSuccess<"file.download_url"> & {
      url: string;
      method: "GET";
      path: string;
      expiresAt: string;
    }
  >;

  createUploadUrl(input: {
    sandboxId: string;
    path: string;
    ttlSeconds?: number;
  }): Promise<
    BoatSuccess<"file.upload_url"> & {
      url: string;
      method: "PUT";
      path: string;
      expiresAt: string;
    }
  >;

  downloadArtifact(input: {
    sandboxId: string;
    path: string;
  }): Promise<Uint8Array>;
}
```

### API semantics

- `readFile` (`GET /sandboxes/{sandboxId}/files`): reads a file by `path`. `encoding` defaults to `utf8`; `base64` reads binary. Files over 5 MiB after decoding return 413 `file_too_large`, with `error.details.maxBytes` and `sizeBytes`. On a starting sandbox the call waits until ready, up to 60 seconds.
- `writeFile` (`PUT /sandboxes/{sandboxId}/files`): writes or overwrites a file, decoding `content` according to `encoding`; the encoded content cannot exceed 5 MiB. On a starting sandbox it also waits up to 60 seconds; a 200 means the file is on the sandbox disk. Requires `file.write`.
- `deleteFile` (`DELETE /files`): deletes a file or directory. Directories require `recursive=true`; a symlink is deleted itself, never its target; `/home/user` and `/tmp` themselves cannot be deleted. Requires `file.write`.
- `listFiles` (`GET /files/list`): lists one level, defaulting to `/home/user`, sorted by name, without following symlinks. `FileEntry` contains `name`, absolute `path`, `isDir`, `isSymlink`, `size`, octal `mode` and `modifiedAt`; owner/group are not returned. `truncated=true` above 10,000 entries. Requires `file.read`.
- `getFileInfo` (`GET /files/info`): returns `FileEntry` metadata for one path. Requires `file.read`.
- `createFolder` (`POST /files/folder`): creates a directory and missing parents; an existing directory is not an error; accepts an optional octal `mode`. Returns the created `FileEntry` (`type: "folder.created"`). Requires `file.write`.
- `moveFile` (`POST /files/move`): moves or renames a file/directory, including across `/home/user` and `/tmp`; creates missing destination parents; moves symlinks as links; an existing destination is an error unless `overwrite=true`. Requires `file.write`.
- `setFilePermissions` (`POST /files/permissions`): changes permission bits only (octal string); in Boat files belong to the sandbox user, so owner/group do not change. Returns the updated `FileEntry`. Requires `file.write`.
- `searchFiles` (`GET /files/search`): recursively matches file/directory basenames under `path` against glob `pattern` (e.g. `*.py`), without following symlinks; returns at most 10,000 absolute paths with `truncated`; reports partial failures in `errors`. Requires `file.read`.
- `findInFiles` (`GET /files/find`): finds lines containing `pattern` under `path`. `pattern` is literal text by default; `regex=true` uses an extended regular expression. Skips binary files and symlinks; stops at 1,000 matches, truncating each line to 500 characters; `errors` reports partial failures. Requires `file.read`.
- `replaceInFiles` (`POST /files/replace`): replaces literal text in 1–100 files from `paths` (up to 5 MiB each), replacing every occurrence of `pattern` byte-for-byte without changing the rest of the file; `newValue=""` deletes matches. Returns per-file `success`, `replacements` and optional `error`; one failing file does not stop the others. Requires `file.write`.
- `createDownloadUrl` (`POST /files/download-url`): returns a short-lived signed URL served by the sandbox itself, bound to one path and the GET method; no `Authorization` header is needed, and it downloads raw bytes of any size. `ttlSeconds` defaults to 900 and ranges 1–3600; expiry is returned in `expiresAt`. Treat the URL as a secret. Requires `file.read`.
- `createUploadUrl` (`POST /files/upload-url`): returns a signed URL bound to one path and the PUT method; PUT the raw request body to upload, with no size limit. Upload creates missing directories and replaces an existing file only after the upload completes. `ttlSeconds` follows the same rules. Requires `file.write`.
- `downloadArtifact` (`GET /sandboxes/{sandboxId}/artifacts`): downloads one file as raw bytes, up to 50 MiB, confined to `/home/user` or `/tmp`.

### Additional information

- Base URL is `https://boat.dev/api/v1`; authentication uses `Authorization: Bearer boat_...`. Errors use `BoatErrorEnvelope`; `413` responses carry `error.details.maxBytes` and `sizeBytes`.
- Read, write and signed-URL paths are canonicalized and must resolve under `/home/user` or `/tmp`; relative paths resolve against `/home/user`; anything else returns 400 `invalid_path`.
- Signed URLs do not work on a sandbox with `inbound: boat-only` (with or without an address list); use the JSON file APIs there. Until expiry, anyone holding a signed URL can use it.
- Permission scopes: read-side operations need `file.read`; write, delete, folder creation, move, permissions, replace and upload URLs need `file.write`.
- No file-watch endpoint and no chunked or offset read/write API are documented; large files use signed URLs. The `boat scp` CLI and similar commands use the file APIs above.
