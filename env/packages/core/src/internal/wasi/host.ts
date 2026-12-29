import { type Cause, Effect, Exit, Option, Queue, Scope } from "effect";

import type { File, FileHandleEnv } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import type { Entry } from "#/FileSystemTypes.ts";
import * as Preview1 from "#/internal/wasi/preview1.ts";

const { Errno, FdFlag, FileType, OpenFlag, Right } = Preview1;

type Pipe = Queue.Queue<Uint8Array, Cause.Done>;

interface Stdio {
  readonly stdin: Pipe;
  readonly stdout: Pipe;
  readonly stderr: Pipe;
}

interface DescriptorFlags {
  readonly rights: number;
  readonly flags: number;
}

interface Device extends DescriptorFlags {
  readonly type: typeof FileType.device;
  readonly pipe: Pipe;
}

interface Directory extends DescriptorFlags {
  readonly type: typeof FileType.directory;
  path: string;
  readonly inherit: number;
  entries?: ReadonlyArray<Entry>;
}

interface OpenFile extends DescriptorFlags {
  readonly type: typeof FileType.file;
  readonly path: string;
  readonly scope: Scope.Closeable;
  readonly file: File;
  position: number;
}

type Descriptor = Device | Directory | OpenFile;

type PathRequest = Extract<Preview1.Request, { readonly 2: string }>;

const reserved = /(?:^|\/)\.{1,2}\/*$/;
const directoryOnly = (name: string) => name.endsWith("/") || reserved.test(name);

const within = (path: string, root: string) => path === root || path.startsWith(root + "/");

export const resolve = (root: string, path: string) => {
  if (!path || path.includes("\0")) return;
  const parts: Array<string> = [];

  for (const part of path.split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part && part !== ".") {
      parts.push(part);
    }
  }

  if (!parts.length) return root;

  return (root === "/" ? "/" : root + "/") + parts.join("/");
};

const readStdin = (stdin: Pipe) => {
  let pending: Uint8Array | undefined;

  return Effect.fnUntraced(function* (size: number) {
    while (!pending?.length) {
      const chunk = yield* Queue.take(stdin).pipe(Effect.option);

      if (Option.isNone(chunk)) return new Uint8Array();
      pending = chunk.value;
    }

    const data = pending.subarray(0, size);
    pending = pending.length > size ? pending.subarray(size) : undefined;

    return data.length === data.buffer.byteLength ? data : Uint8Array.from(data);
  });
};

const seek = Effect.fnUntraced(function* (
  fs: FileSystemEnv,
  fd: OpenFile,
  offset: number,
  origin: number,
) {
  if (origin < 0 || origin > 2) return -Errno.invalid;
  let base = 0;

  if (origin === 1) base = fd.position;

  if (origin === 2) base = (yield* fs.stat(fd.path)).size;

  const position = base + offset;

  if (!Number.isSafeInteger(position) || position < 0) return -Errno.invalid;

  yield* fd.file.seek(position, "start");
  fd.position = position;

  return position;
});

export const make = (fs: FileSystemEnv, handles: FileHandleEnv, scope: Scope.Scope, io: Stdio) => {
  const descriptors = new Map<number, Descriptor>();
  const inodes = new Map<string, number>();
  const input = readStdin(io.stdin);

  let next = 0;

  const register = (fd: Descriptor) => {
    const id = next++;
    descriptors.set(id, fd);

    return id;
  };

  for (const pipe of [io.stdin, io.stdout, io.stderr]) {
    const rights = pipe === io.stdin ? Right.read : Right.write;
    register({ type: FileType.device, pipe, rights: rights | Right.stat, flags: 0 });
  }

  register({
    path: "/",
    type: FileType.directory,
    rights: Preview1.allRights,
    inherit: Preview1.allRights,
    flags: 0,
  });

  let nextInode = 4;

  const fileStat = Effect.fnUntraced(function* (path: string, requireDirectory = false) {
    const info = yield* fs.stat(path);

    if (requireDirectory && info.type !== "directory") return -Errno.notDirectory;
    let inode = inodes.get(path);

    if (inode === undefined) {
      inode = nextInode++;
      inodes.set(path, inode);
    }

    return Preview1.stat(inode, info);
  });

  const close = Effect.fnUntraced(function* (id: number, fd: Descriptor) {
    descriptors.delete(id);

    if (fd.type === FileType.file) yield* Scope.close(fd.scope, Exit.void);

    if (fd.type === FileType.device) {
      if (fd.pipe === io.stdin) yield* Queue.shutdown(fd.pipe);
      else yield* Queue.end(fd.pipe);
    }

    return 0;
  });

  // A handle backed by a path must never follow a replacement at that path.
  const invalidate = Effect.fnUntraced(function* (path: string) {
    for (const [id, fd] of descriptors) {
      if (fd.type !== FileType.device && within(fd.path, path)) yield* close(id, fd);
    }

    inodes.delete(path);
  });

  const acquireFile = Effect.fnUntraced(function* (
    path: string,
    { flags, rights }: DescriptorFlags,
    position: number,
    truncate: boolean,
  ) {
    const child = yield* Scope.fork(scope);
    const access = flags & FdFlag.append ? "append" : rights & Right.write ? "readWrite" : "read";

    const file = yield* handles.open(path, { access }).pipe(
      Effect.tap((file) => (truncate ? file.truncate() : Effect.void)),
      Effect.tap((file) => (position ? file.seek(position, "start") : Effect.void)),
      Effect.provideService(Scope.Scope, child),
      Effect.onError(() => Scope.close(child, Exit.void)),
    );

    return {
      type: FileType.file,
      path,
      file,
      scope: child,
      rights,
      flags,
      position,
    } satisfies OpenFile;
  });

  const rename = Effect.fnUntraced(function* (from: string, to: string) {
    if (to.startsWith(from + "/")) return -Errno.invalid;
    yield* fs.rename(from, to);

    if (from === to) return 0;

    yield* invalidate(to);

    for (const [id, fd] of descriptors) {
      if (fd.type === FileType.device || !within(fd.path, from)) continue;
      const path = to + fd.path.slice(from.length);

      if (fd.type === FileType.directory) {
        fd.path = path;
        continue;
      }

      // Path-backed files need a new handle. A failed reopen cannot undo the rename.
      yield* close(id, fd);
      const reopened = yield* acquireFile(path, fd, fd.position, false).pipe(Effect.option);

      if (Option.isSome(reopened)) descriptors.set(id, reopened.value);
    }

    for (const [path, inode] of inodes) {
      if (within(path, from)) {
        inodes.delete(path);
        inodes.set(to + path.slice(from.length), inode);
      }
    }

    return 0;
  });

  const open = Effect.fnUntraced(function* (
    fd: Directory,
    path: string,
    request: Extract<PathRequest, { readonly 0: "open" }>,
  ) {
    const [, , name, flags, rights, inherit, fdFlags] = request;
    const create = (flags & OpenFlag.create) !== 0;
    const truncate = (flags & OpenFlag.truncate) !== 0;
    const writable = (rights & Right.write) !== 0;
    const append = (fdFlags & FdFlag.append) !== 0;

    if (!(fd.rights & Right.open)) return -Errno.notCapable;

    if (create && !(fd.rights & Right.createFile)) return -Errno.notCapable;

    if (truncate && !(fd.rights & Right.pathSetSize)) return -Errno.notCapable;

    if ((rights | inherit) & ~fd.inherit) return -Errno.notCapable;

    if ((truncate || append) && !writable) return -Errno.notCapable;

    if (create && flags & OpenFlag.directory) return -Errno.invalid;

    const info = yield* fs
      .stat(path)
      .pipe(Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.undefined));

    if (directoryOnly(name) && info?.type === "file") return -Errno.notDirectory;

    if (info && create && flags & OpenFlag.exclusive) return -Errno.exists;

    if (!info && (!create || directoryOnly(name))) return -Errno.notFound;

    if (info?.type === "directory") {
      if (writable) return -Errno.isDirectory;

      return register({ path, type: FileType.directory, rights, inherit, flags: fdFlags });
    }

    if (flags & OpenFlag.directory) return -Errno.notDirectory;

    if (!info) {
      if (!fs.createFile) return -Errno.notSupported;
      const createFile = fs.createFile(path);

      if (flags & OpenFlag.exclusive) yield* createFile;
      else {
        yield* createFile.pipe(
          Effect.catchReason("FileSystemError", "FileSystemAlreadyExists", () => Effect.void),
        );
      }
    }

    const file = yield* acquireFile(path, { flags: fdFlags, rights }, 0, truncate);

    return register(file);
  });

  const read = Effect.fnUntraced(function* (fd: Descriptor, size: number) {
    if (size < 0 || size > Preview1.maxBytes) return -Errno.invalid;

    if (!(fd.rights & Right.read)) return -Errno.badFd;

    if (size === 0) return new Uint8Array();

    if (fd.type === FileType.device) return yield* input(size);

    if (fd.type === FileType.directory) return -Errno.isDirectory;

    const data = yield* fd.file.read(size);

    if (Option.isNone(data)) return new Uint8Array();
    fd.position += data.value.length;

    return data.value;
  });

  const write = Effect.fnUntraced(function* (fd: Descriptor, data: Uint8Array) {
    if (data.length > Preview1.maxBytes) return -Errno.invalid;

    if (!(fd.rights & Right.write)) return -Errno.badFd;

    if (fd.type === FileType.device) {
      const ok = yield* Queue.offer(fd.pipe, data);

      return ok ? data.length : -Errno.pipe;
    }

    if (fd.type === FileType.directory) return -Errno.isDirectory;

    yield* fd.file.write(data);

    if (fd.flags & FdFlag.append) {
      fd.position = (yield* fs.stat(fd.path)).size;
      yield* fd.file.seek(fd.position, "start");
    } else {
      fd.position += data.length;
    }

    return data.length;
  });

  const at = Effect.fnUntraced(function* (fd: Directory, request: PathRequest) {
    const [op, , name] = request;
    const path = resolve(fd.path, name);

    if (!path) return -Errno.notCapable;

    if (op === "open") return yield* open(fd, path, request);

    if (op === "pathstat") {
      if (!(fd.rights & Right.pathStat)) return -Errno.notCapable;

      return yield* fileStat(path, directoryOnly(name));
    }

    if (path === "/") return -Errno.notCapable;

    if (reserved.test(name) && op !== "unlink" && op !== "rmdir") return -Errno.invalid;

    switch (op) {
      case "mkdir":
        if (!(fd.rights & Right.createDirectory)) return -Errno.notCapable;
        yield* fs.makeDirectory(path);

        return 0;
      case "unlink":
      case "rmdir": {
        const right = op === "unlink" ? Right.unlink : Right.removeDirectory;

        if (!(fd.rights & right)) return -Errno.notCapable;

        const info = yield* fs.stat(path);

        if (info.type === "file" && (op === "rmdir" || directoryOnly(name)))
          return -Errno.notDirectory;

        if (info.type === "directory" && op === "unlink") return -Errno.isDirectory;

        if (reserved.test(name)) return -Errno.invalid;
        yield* fs.remove(path);
        yield* invalidate(path);

        return 0;
      }

      case "rename": {
        const [, , , targetId, destination] = request;
        const target = descriptors.get(targetId);

        if (!target) return -Errno.badFd;

        if (target.type !== FileType.directory) return -Errno.notDirectory;

        if (!(fd.rights & Right.renameSource) || !(target.rights & Right.renameTarget)) {
          return -Errno.notCapable;
        }

        const to = resolve(target.path, destination);

        if (!to || to === "/") return -Errno.notCapable;

        if (reserved.test(destination)) return -Errno.invalid;

        if (directoryOnly(name) || directoryOnly(destination)) {
          if ((yield* fs.stat(path)).type !== "directory") return -Errno.notDirectory;
        }

        return yield* rename(path, to);
      }
    }
  });

  const dispatch = Effect.fnUntraced(function* (request: Preview1.Request) {
    const [op, id] = request;
    const fd = descriptors.get(id);

    if (!fd) return -Errno.badFd;

    switch (op) {
      case "close":
        return yield* close(id, fd);
      case "stat":
        if (!(fd.rights & Right.stat)) return -Errno.notCapable;

        return fd.type === FileType.device ? Preview1.stat(id) : yield* fileStat(fd.path);
      case "fdstat":
        return Preview1.fdstat(
          fd.type,
          fd.flags,
          fd.rights,
          fd.type === FileType.directory ? fd.inherit : 0,
        );
      case "tell":
        if (fd.type !== FileType.file) return -Errno.illegalSeek;

        return fd.rights & Right.tell ? fd.position : -Errno.notCapable;
      case "read":
        return yield* read(fd, request[2]);
      case "write":
        return yield* write(fd, request[2]);
      case "seek":
        if (fd.type !== FileType.file) return -Errno.illegalSeek;

        if (!(fd.rights & Right.seek)) return -Errno.notCapable;

        return yield* seek(fs, fd, request[2], request[3]);
      case "truncate":
        if (fd.type !== FileType.file || !(fd.rights & Right.write)) return -Errno.badFd;

        if (!(fd.rights & Right.setSize)) return -Errno.notCapable;

        if (request[2] < 0) return -Errno.invalid;
        yield* fd.file.truncate(request[2]);
        yield* fd.file.seek(fd.position, "start");

        return 0;
    }

    if (fd.type !== FileType.directory) return -Errno.notDirectory;

    if (op === "readdir") {
      if (!(fd.rights & Right.readDirectory)) return -Errno.notCapable;
      const [, , start, size] = request;

      if (start < 0 || size < 0 || size > Preview1.maxBytes) return -Errno.invalid;

      if (!fd.entries || !start) fd.entries = yield* fs.readDirectory(fd.path);

      return Preview1.readdir(fd.entries, start, size);
    }

    return yield* at(fd, request);
  });

  return (request: Array<string | number | Uint8Array>): Effect.Effect<number | Uint8Array> =>
    Preview1.isRequest(request)
      ? dispatch(request).pipe(Effect.catch((error) => Effect.succeed(-Preview1.errno(error))))
      : Effect.succeed(-Errno.invalid);
};
