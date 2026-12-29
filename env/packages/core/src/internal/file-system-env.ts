import * as Bytes from "@trajs/bytes/Bytes";
import { Clock, Context, Effect, Option, Order, Stream } from "effect";

import type { Access } from "#/FileHandleEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";

export interface MemoryFile {
  readonly type: "file";
  data: Uint8Array;
  modifiedAt: number;
}

type Entry = Directory | MemoryFile;

const key = "@trajs/env/internal/MemoryFiles";

export const memoryFiles = Context.Service<
  typeof key,
  (path: string, access: Access) => Effect.Effect<MemoryFile, FileSystemError>
>(key);

class Directory {
  readonly type = "directory" as const;
  readonly children = new Map<string, Entry>();
  modifiedAt: number;

  constructor(now: number) {
    this.modifiedAt = now;
  }

  set(name: string, entry: Entry, now = entry.modifiedAt): void {
    if (!this.children.has(name)) this.modifiedAt = now;

    this.children.set(name, entry);
  }

  addFile(name: string, now: number, data = new Uint8Array()): MemoryFile {
    const file: MemoryFile = { type: "file", data, modifiedAt: now };

    this.set(name, file);

    return file;
  }

  remove(name: string, now: number): void {
    this.children.delete(name);
    this.modifiedAt = now;
  }
}

const parsePath = (path: string) => {
  const parts = path.split("/");
  const last = parts.at(-1);
  const segments: Array<string> = [];

  for (const segment of parts) {
    if (segment === "..") {
      segments.pop();
    } else if (segment !== "" && segment !== ".") {
      segments.push(segment);
    }
  }

  const name = segments.pop();
  const directoryOnly = last === "" || last === "." || last === "..";

  return { segments, name, directoryOnly };
};

export const makeMemory = Effect.gen(function* () {
  const root = new Directory(yield* Clock.currentTimeMillis);

  // Successful lookups stay synchronous so another fiber cannot interleave a mutation.
  const lookup = function* (
    path: string,
    options?: { readonly createParentsAt?: number; readonly exclude?: Entry },
  ) {
    if (path.includes("\0")) return yield* FileSystemError.invalidPath(path);

    const { segments, name, directoryOnly } = parsePath(path);
    let parent = root;

    for (const segment of segments) {
      let child = parent.children.get(segment);

      if (child === undefined) {
        const now = options?.createParentsAt;

        if (now === undefined) return yield* FileSystemError.notFound(path);

        child = new Directory(now);
        parent.set(segment, child);
      }

      if (child.type !== "directory") return yield* FileSystemError.typeMismatch(path, "directory");

      if (child === options?.exclude) return yield* FileSystemError.invalidPath(path);

      parent = child;
    }

    const entry = name === undefined ? root : parent.children.get(name);

    return { parent, name, entry, directoryOnly };
  };

  const existing = function* (path: string) {
    const { parent, name, entry, directoryOnly } = yield* lookup(path);

    if (entry === undefined) return yield* FileSystemError.notFound(path);

    if (directoryOnly && entry.type === "file") {
      return yield* FileSystemError.typeMismatch(path, "directory");
    }

    return { parent, name, entry };
  };

  const open = Effect.fnUntraced(function* (path: string, access: Access, data?: Uint8Array) {
    const now = yield* Clock.currentTimeMillis;
    const { parent, name, entry, directoryOnly } = yield* lookup(path);

    if (!entry && access !== "write" && access !== "append") {
      return yield* FileSystemError.notFound(path);
    }

    if (name === undefined || directoryOnly || entry?.type === "directory") {
      return yield* FileSystemError.typeMismatch(path, "file");
    }

    if (entry && access !== "write") return entry;

    const content = data ? new Uint8Array(data) : new Uint8Array();

    if (!entry) return parent.addFile(name, now, content);

    entry.data = content;
    entry.modifiedAt = now;

    return entry;
  });

  const fs: FileSystemEnv = {
    stat: Effect.fnUntraced(function* (path) {
      const { entry } = yield* existing(path);

      return {
        type: entry.type,
        size: entry.type === "file" ? entry.data.byteLength : 0,
        modifiedAt: Option.some(new Date(entry.modifiedAt)),
      };
    }),
    readDirectory: Effect.fnUntraced(function* (path) {
      const { entry } = yield* existing(path);

      if (entry.type !== "directory") return yield* FileSystemError.typeMismatch(path, "directory");

      return Array.from(entry.children, ([name, child]) => ({ name, type: child.type })).sort(
        (left, right) => Order.String(left.name, right.name),
      );
    }),
    createFile: Effect.fnUntraced(function* (path) {
      const now = yield* Clock.currentTimeMillis;
      const { parent, name, entry, directoryOnly } = yield* lookup(path);

      if (name === undefined || entry) return yield* FileSystemError.alreadyExists(path);

      if (directoryOnly) return yield* FileSystemError.typeMismatch(path, "file");

      parent.addFile(name, now);
    }),
    makeDirectory: Effect.fnUntraced(function* (path, options) {
      const now = yield* Clock.currentTimeMillis;
      const recursive = options?.recursive === true;

      const { parent, name, entry } = yield* lookup(path, {
        createParentsAt: recursive ? now : undefined,
      });

      if (recursive && entry?.type === "directory") return;

      if (name === undefined || entry !== undefined) {
        return yield* FileSystemError.alreadyExists(path);
      }

      parent.set(name, new Directory(now));
    }),
    remove: Effect.fnUntraced(function* (path, options) {
      const now = yield* Clock.currentTimeMillis;
      const { parent, name, entry } = yield* existing(path);

      if (name === undefined) return yield* FileSystemError.invalidPath(path);

      if (entry.type === "directory" && entry.children.size > 0 && !options?.recursive) {
        return yield* FileSystemError.directoryNotEmpty(path);
      }

      parent.remove(name, now);
    }),
    rename: Effect.fnUntraced(function* (from, to) {
      const now = yield* Clock.currentTimeMillis;
      const source = yield* existing(from);

      if (source.name === undefined) return yield* FileSystemError.invalidPath(from);

      const target = yield* lookup(to, { exclude: source.entry });

      if (target.name === undefined) return yield* FileSystemError.invalidPath(to);

      if (target.directoryOnly && source.entry.type === "file") {
        return yield* FileSystemError.typeMismatch(to, "file");
      }

      if (target.entry === source.entry) return;

      if (target.entry !== undefined) return yield* FileSystemError.alreadyExists(to);

      source.parent.remove(source.name, now);
      target.parent.set(target.name, source.entry, now);
    }),
    read: Effect.fnUntraced(function* (path) {
      const { entry } = yield* existing(path);

      if (entry.type !== "file") return yield* FileSystemError.typeMismatch(path, "file");

      return Bytes.makeFromUint8Array(entry.data).stream({ bytesToRead: entry.data.byteLength });
    }, Stream.unwrap),
    write: (path, data) => open(path, "write", data).pipe(Effect.asVoid),
  };

  return { fs, open };
});
