import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import { FileSystemError } from "@trajs/env/FileSystemError";
import type * as FileSystemTypes from "@trajs/env/FileSystemTypes";
import { Effect, Layer, Option, Sink, Stream } from "effect";

// OPFS addresses an entry by handle, so a path resolves from the root handle one
// segment at a time. An empty segment and `.` name the directory itself, and
// `..` would leave the root, so it is an invalid path.
const segmentsOf = (path: string): Effect.Effect<ReadonlyArray<string>, FileSystemError> => {
  const segments = path.split("/").filter((segment) => segment !== "" && segment !== ".");

  return segments.includes("..")
    ? Effect.fail(FileSystemError.invalidPath(path))
    : Effect.succeed(segments);
};

const nameOf = (cause: unknown): string | undefined =>
  cause instanceof DOMException ? cause.name : undefined;

// OPFS states a failure as a `DOMException` whose name is the reason. An
// operation that needs one kind names that kind, since the platform reports both
// a missing entry and the other kind as failures of its own.
const errorOf =
  (path: string, expected?: FileSystemTypes.EntryType) =>
  (cause: unknown): FileSystemError => {
    switch (nameOf(cause)) {
      case "NotFoundError":
        return FileSystemError.notFound(path);
      case "TypeMismatchError":
        return expected === undefined
          ? FileSystemError.failed(path, cause)
          : FileSystemError.typeMismatch(path, expected);
      // Removing a directory that still holds an entry.
      case "InvalidModificationError":
        return FileSystemError.directoryNotEmpty(path);
      case "NotAllowedError":
        return FileSystemError.permissionDenied(path);
      case "SyntaxError":
        return FileSystemError.invalidPath(path);
      default:
        return FileSystemError.failed(path, cause);
    }
  };

type Entry =
  | { readonly kind: "directory"; readonly handle: FileSystemDirectoryHandle }
  | { readonly kind: "file"; readonly handle: FileSystemFileHandle };

// Asking for a directory is the only way to learn whether a name holds one: OPFS
// answers a name of the other kind with a `TypeMismatchError`.
const childOf = async (parent: FileSystemDirectoryHandle, name: string): Promise<Entry> => {
  try {
    return { kind: "directory", handle: await parent.getDirectoryHandle(name) };
  } catch (error) {
    if (nameOf(error) !== "TypeMismatchError") {
      throw error;
    }

    return { kind: "file", handle: await parent.getFileHandle(name) };
  }
};

const childOrNone = async (
  parent: FileSystemDirectoryHandle,
  name: string,
): Promise<Option.Option<Entry>> => {
  try {
    return Option.some(await childOf(parent, name));
  } catch (error) {
    if (nameOf(error) === "NotFoundError") {
      return Option.none();
    }

    throw error;
  }
};

const directoryAt = async (
  root: FileSystemDirectoryHandle,
  segments: ReadonlyArray<string>,
): Promise<FileSystemDirectoryHandle> => {
  let directory = root;

  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment);
  }

  return directory;
};

const entryAt = async (
  root: FileSystemDirectoryHandle,
  segments: ReadonlyArray<string>,
): Promise<Entry> => {
  const name = segments.at(-1);
  const parent = await directoryAt(root, segments.slice(0, -1));

  return name === undefined ? { kind: "directory", handle: parent } : await childOf(parent, name);
};

// Creating a directory creates the parents it walks, which a recursive creation
// wants and a stated one must refuse.
const createDirectoryAt = async (
  root: FileSystemDirectoryHandle,
  segments: ReadonlyArray<string>,
): Promise<void> => {
  let directory = root;

  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, { create: true });
  }
};

// OPFS has no rename, so a move copies the entry and then removes it.
const copyInto = async (
  entry: Entry,
  parent: FileSystemDirectoryHandle,
  name: string,
): Promise<void> => {
  if (entry.kind === "file") {
    const file = await entry.handle.getFile();
    const handle = await parent.getFileHandle(name, { create: true });
    await file.stream().pipeTo(await handle.createWritable());

    return;
  }

  const directory = await parent.getDirectoryHandle(name, { create: true });

  for await (const childName of entry.handle.keys()) {
    await copyInto(await childOf(entry.handle, childName), directory, childName);
  }
};

export const make = (root: FileSystemDirectoryHandle): FileSystemEnv.FileSystem => {
  const directoryOf = (path: string) =>
    Effect.gen(function* () {
      const segments = yield* segmentsOf(path);

      return yield* Effect.tryPromise({
        try: () => directoryAt(root, segments),
        catch: errorOf(path, "directory"),
      });
    });

  const entryOf = (path: string) =>
    Effect.gen(function* () {
      const segments = yield* segmentsOf(path);

      // Every segment but the last one names a directory, so a name that holds a
      // file there is the wrong kind rather than a failure of its own.
      return yield* Effect.tryPromise({
        try: () => entryAt(root, segments),
        catch: errorOf(path, "directory"),
      });
    });

  const fileOf = (path: string) =>
    Effect.gen(function* () {
      const entry = yield* entryOf(path);

      if (entry.kind === "directory") {
        return yield* FileSystemError.typeMismatch(path, "file");
      }

      return yield* Effect.tryPromise({
        try: () => entry.handle.getFile(),
        catch: errorOf(path),
      });
    });

  // A write replaces whatever the path held, so a directory there is the wrong
  // kind, and a missing parent stays missing.
  const writableOf = (path: string) =>
    Effect.gen(function* () {
      const segments = yield* segmentsOf(path);
      const name = segments.at(-1);

      if (name === undefined) {
        return yield* FileSystemError.typeMismatch(path, "file");
      }

      const parent = yield* Effect.tryPromise({
        try: () => directoryAt(root, segments.slice(0, -1)),
        catch: errorOf(path, "directory"),
      });

      const existing = yield* Effect.tryPromise({
        try: () => childOrNone(parent, name),
        catch: errorOf(path),
      });

      if (Option.isSome(existing) && existing.value.kind === "directory") {
        return yield* FileSystemError.typeMismatch(path, "file");
      }

      return yield* Effect.tryPromise({
        try: async () => {
          const handle = await parent.getFileHandle(name, { create: true });

          return handle.createWritable();
        },
        catch: errorOf(path, "file"),
      });
    });

  const fileSystem: FileSystemEnv.FileSystem = {
    stat: (path) =>
      Effect.gen(function* () {
        const entry = yield* entryOf(path);

        if (entry.kind === "directory") {
          return {
            type: "directory",
            size: 0,
            modifiedAt: Option.none(),
          };
        }

        const file = yield* Effect.tryPromise({
          try: () => entry.handle.getFile(),
          catch: errorOf(path),
        });

        return {
          type: "file",
          size: file.size,
          modifiedAt: Option.some(new Date(file.lastModified)),
        };
      }),
    readDirectory: (path) =>
      Effect.gen(function* () {
        const directory = yield* directoryOf(path);

        return yield* Effect.tryPromise({
          try: async () => {
            const entries: Array<FileSystemTypes.Entry> = [];

            for await (const [name, handle] of directory.entries()) {
              entries.push({ name, type: handle.kind });
            }

            return entries;
          },
          catch: errorOf(path, "directory"),
        });
      }),
    makeDirectory: (path, options) =>
      Effect.gen(function* () {
        const segments = yield* segmentsOf(path);
        const name = segments.at(-1);

        // The root already exists, so only a recursive creation accepts it.
        if (name === undefined) {
          return options?.recursive === true
            ? undefined
            : yield* FileSystemError.alreadyExists(path);
        }

        if (options?.recursive === true) {
          return yield* Effect.tryPromise({
            try: () => createDirectoryAt(root, segments),
            catch: errorOf(path, "directory"),
          });
        }

        const parent = yield* Effect.tryPromise({
          try: () => directoryAt(root, segments.slice(0, -1)),
          catch: errorOf(path, "directory"),
        });

        const existing = yield* Effect.tryPromise({
          try: () => childOrNone(parent, name),
          catch: errorOf(path),
        });

        if (Option.isSome(existing)) {
          return yield* FileSystemError.alreadyExists(path);
        }

        return yield* Effect.tryPromise({
          try: async () => {
            await parent.getDirectoryHandle(name, { create: true });
          },
          catch: errorOf(path, "directory"),
        });
      }),
    remove: (path, options) =>
      Effect.gen(function* () {
        const segments = yield* segmentsOf(path);
        const name = segments.at(-1);

        if (name === undefined) {
          return yield* FileSystemError.invalidPath(path);
        }

        const parent = yield* Effect.tryPromise({
          try: () => directoryAt(root, segments.slice(0, -1)),
          catch: errorOf(path, "directory"),
        });

        return yield* Effect.tryPromise({
          try: () => parent.removeEntry(name, { recursive: options?.recursive === true }),
          catch: errorOf(path),
        });
      }),
    rename: (from, to) =>
      Effect.gen(function* () {
        const source = yield* segmentsOf(from);
        const target = yield* segmentsOf(to);
        const name = target.at(-1);

        // A move states an entry on either side, and the root is not one.
        if (source.length === 0) {
          return yield* FileSystemError.invalidPath(from);
        }

        if (name === undefined) {
          return yield* FileSystemError.invalidPath(to);
        }

        // Copying a directory into itself would never finish.
        if (
          source.length < target.length &&
          source.every((segment, index) => target[index] === segment)
        ) {
          return yield* FileSystemError.invalidPath(to);
        }

        const entry = yield* entryOf(from);

        const parent = yield* Effect.tryPromise({
          try: () => directoryAt(root, target.slice(0, -1)),
          catch: errorOf(to, "directory"),
        });

        const existing = yield* Effect.tryPromise({
          try: () => childOrNone(parent, name),
          catch: errorOf(to),
        });

        if (Option.isSome(existing)) {
          return yield* FileSystemError.alreadyExists(to);
        }

        yield* Effect.tryPromise({
          try: () => copyInto(entry, parent, name),
          catch: errorOf(to),
        });

        return yield* fileSystem.remove(from, { recursive: true });
      }),
    read: (path) =>
      fileOf(path).pipe(
        Effect.map((file) =>
          Stream.fromReadableStream({
            evaluate: () => file.stream(),
            onError: errorOf(path),
          }),
        ),
        Stream.unwrap,
      ),
    write: (path) =>
      writableOf(path).pipe(
        Effect.map((writable) =>
          Sink.fromWritableStream<Uint8Array, FileSystemError>({
            evaluate: () => writable,
            onError: errorOf(path),
          }),
        ),
        Sink.unwrap,
      ),
  };

  return fileSystem;
};

// The origin's storage manager states the root handle, and a context without
// OPFS states the failure when the layer builds.
export const layer: Layer.Layer<FileSystemEnv.FileSystem, FileSystemError> = Layer.effect(
  FileSystemEnv.FileSystem,
  Effect.map(
    Effect.tryPromise({
      try: () => navigator.storage.getDirectory(),
      catch: errorOf("/"),
    }),
    make,
  ),
);
