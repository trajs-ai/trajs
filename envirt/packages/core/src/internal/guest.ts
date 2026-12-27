import { basename, dirname, resolve } from "node:path/posix";

import { type FileSystemEnv, FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Effect, MutableList, Option, Stream } from "effect";
import type { Deferred, JSValueHandle, QuickJS } from "quickjs-wasi";

import * as Temp from "#/internal/temp.ts";

export const read = Effect.fnUntraced(function* (fs: FileSystemEnv.FileSystemEnv, path: string) {
  if ((yield* fs.stat(path)).type !== "file")
    return yield* FileSystemError.typeMismatch(path, "file");

  return yield* fs.read(path).pipe(Stream.decodeText(), Stream.mkString);
});

const tempOptions = (arg?: JSValueHandle) => {
  if (arg && !arg.isUndefined && !arg.isObject) throw new TypeError("Expected options");

  const option = (key: string) => {
    if (!arg || arg.isUndefined) return undefined;

    return arg.getProp(key).consume((value) => {
      if (value.isUndefined) return undefined;

      if (!value.isString) throw new TypeError("Expected a string");

      const text = value.toString();

      if (text.includes("\0") || (key !== "dir" && text.includes("/")))
        throw new TypeError("Invalid " + key);

      return text;
    });
  };

  return { dir: option("dir"), prefix: option("prefix") ?? "", suffix: option("suffix") ?? "" };
};

export const install = (
  vm: QuickJS,
  fs: FileSystemEnv.FileSystemEnv,
  directory: string,
  temp: string,
  outDir: string,
) => {
  const pending = MutableList.make<{
    readonly operation: Effect.Effect<unknown, FileSystemError>;
    readonly deferred: Deferred;
  }>();

  const encoder = new TextEncoder();
  const outParent = dirname(outDir);
  const hidden = basename(outDir);

  const resolvePath = (name: string) => {
    if (!name || name.includes("\0")) throw new TypeError("Invalid path");

    const path = resolve(directory, name);

    if (outDir && (path === outDir || path.startsWith(outDir + "/")))
      throw new Error("Invalid path");

    return path;
  };

  const pathOf = (value: JSValueHandle) => resolvePath(value?.isString ? value.toString() : "");

  const mutable = (path: string) => {
    if (outDir && (path === "/" || outDir.startsWith(path + "/"))) throw new Error("Invalid path");

    return path;
  };

  const options = (value?: JSValueHandle) => ({
    recursive:
      value?.isObject &&
      value.getProp("recursive").consume((flag) => flag.isBool && flag.toBoolean()),
  });

  const entry = (type: FileSystemTypes.EntryType) => ({
    isFile: type === "file",
    isDirectory: type === "directory",
  });

  const methods = {
    readFile: (path) => fs.read(path).pipe(Stream.mkUint8Array),
    readTextFile: (path) => read(fs, path),
    writeFile: (path, data) => {
      if (data?.className !== "Uint8Array") throw new TypeError("Expected a Uint8Array");

      return fs.write(path, data.toUint8Array());
    },
    writeTextFile: (path, data) => {
      if (!data?.isString) throw new TypeError("Expected a string");

      return fs.write(path, encoder.encode(data.toString()));
    },
    mkdir: (path, arg) => fs.makeDirectory(path, options(arg)),
    remove: (path, arg) => fs.remove(mutable(path), options(arg)),
    rename: (path, to) => fs.rename(mutable(path), mutable(pathOf(to))),
    readDir: (path) =>
      fs
        .readDirectory(path)
        .pipe(
          Effect.map((entries) =>
            entries
              .filter(({ name }) => path !== outParent || name !== hidden)
              .map(({ name, type }) => ({ name, ...entry(type) })),
          ),
        ),
    stat: (path) =>
      fs.stat(path).pipe(
        Effect.map(({ type, size, modifiedAt }) => ({
          ...entry(type),
          size,
          mtime: Option.getOrNull(modifiedAt)?.getTime() ?? null,
        })),
      ),
  } satisfies Record<
    string,
    (path: string, arg: JSValueHandle) => Effect.Effect<unknown, FileSystemError>
  >;

  const enqueue = (operation: Effect.Effect<unknown, FileSystemError>) => {
    const deferred = vm.newPromise();

    MutableList.append(pending, { operation, deferred });

    return deferred.handle;
  };

  vm.withScope(() => {
    const object = vm.newObject();

    for (const [name, run] of Object.entries(methods)) {
      const fn = vm.newFunction(name, (path, arg) => {
        const operation = run(pathOf(path), arg);

        return enqueue(operation);
      });

      vm.setProp(object, name, fn);
    }

    for (const [name, type] of [
      ["makeTempFile", "file"],
      ["makeTempDir", "directory"],
    ] as const) {
      const fn = vm.newFunction(name, (arg) => {
        const { dir, prefix, suffix } = tempOptions(arg);
        const parent = resolvePath(dir ?? temp);

        return enqueue(Temp.create(fs, directory, { type, parent, prefix, suffix }));
      });

      vm.setProp(object, name, fn);
    }

    vm.setProp(vm.global, "fs", object);
    vm.evalCode(`
      (({ readDir, stat }) => {
        fs.readDir = async function* (path) { yield* await readDir(path); };
        fs.stat = async (path) => {
          const info = await stat(path);
          if (info.mtime !== null) info.mtime = new Date(info.mtime);
          return info;
        };
      })(fs);
    `);
  });

  return pending;
};
