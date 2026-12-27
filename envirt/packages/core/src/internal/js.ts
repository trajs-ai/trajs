import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, MutableList, Option, Result, Stream } from "effect";
import {
  type Deferred,
  EvalFlags,
  JSException,
  type JSValueHandle,
  QuickJS,
  type QuickJSOptions,
} from "quickjs-wasi";

import type * as Command from "#/Command.ts";
import { diagnostic, write } from "#/internal/cli.ts";
import * as Temp from "#/internal/temp.ts";

let wasm: Uint8Array | undefined;

const message = (cause: unknown) => {
  if (cause instanceof JSException) cause.dispose();

  return String(cause);
};

const create = (moduleLoader: QuickJSOptions["moduleLoader"], interruptHandler: () => boolean) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        if (!wasm) {
          const url = new URL(import.meta.resolve("quickjs-wasi/quickjs.wasm"));

          wasm = await readFile(url);
        }

        return QuickJS.create({
          wasm,
          memoryLimit: 64 * 1024 * 1024,
          interruptHandler,
          moduleLoader,
        });
      },
      catch: message,
    }),
    (vm) => Effect.sync(() => vm.dispose()),
  );

const installConsole = (vm: QuickJS) => {
  const output: Array<{ stream: "stdout" | "stderr"; text: string }> = [];
  let remaining = 64 * 1024;

  vm.withScope(() => {
    const console = vm.newObject();

    for (const [name, stream] of [
      ["log", "stdout"],
      ["error", "stderr"],
    ] as const) {
      const print = vm.newFunction(name, (...values) => {
        const text = values.join(" ") + "\n";

        remaining -= Buffer.byteLength(text);

        if (remaining < 0) throw new Error("console output limit exceeded");

        const last = output.at(-1);

        if (last?.stream === stream) last.text += text;
        else output.push({ stream, text });

        return vm.undefined;
      });

      vm.setProp(console, name, print);
    }

    vm.setProp(vm.global, "console", console);
  });

  return output;
};

const read = Effect.fnUntraced(function* (fs: FileSystemEnv.FileSystemEnv, path: string) {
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

const installFileSystem = (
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
    if (outDir.startsWith(path + "/")) throw new Error("Invalid path");

    return path;
  };

  const options = (value?: JSValueHandle) => ({
    recursive:
      value?.isObject &&
      value.getProp("recursive").consume((flag) => flag.isBool && flag.toBoolean()),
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
      fs.readDirectory(path).pipe(
        Effect.map((entries) =>
          entries
            .filter(({ name }) => path !== outParent || name !== hidden)
            .map(({ name, type }) => ({
              name,
              isFile: type === "file",
              isDirectory: type === "directory",
            })),
        ),
      ),
    stat: (path) =>
      fs.stat(path).pipe(
        Effect.map(({ type, size, modifiedAt }) => ({
          isFile: type === "file",
          isDirectory: type === "directory",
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

export const js = Effect.fnUntraced(
  function* ({
    args,
    directory,
    environment,
    outDir = "",
  }: Command.Invocation & { readonly outDir?: string }) {
    const [entry] = args;

    if (entry === undefined) return yield* diagnostic("js", "missing script");

    const fs = yield* FileSystemEnv.FileSystemEnv;
    const path = resolve(directory, entry);
    const source = yield* read(fs, outDir + path);
    const sources = new Map([[path, source]]);
    let missing: string | undefined;
    const deadline = performance.now() + 10_000;
    const expired = () => performance.now() >= deadline;

    const created = yield* create(
      {
        normalize: (base, specifier) => {
          if (!specifier.startsWith("./") && !specifier.startsWith("../"))
            throw new Error("Expected a relative import: " + specifier);

          return resolve(dirname(base), specifier);
        },
        load: (name) => {
          const text = sources.get(name);

          if (text !== undefined) return text;

          missing = name;
          throw new Error("Cannot load module: " + name);
        },
      },
      expired,
    ).pipe(Effect.result);

    if (Result.isFailure(created)) return yield* diagnostic("js", created.failure);

    const vm = created.success;
    const output = installConsole(vm);
    const pending = installFileSystem(vm, fs, directory, Temp.directory(environment), outDir);
    let promise: JSValueHandle;

    // Only retry static linking. Once evaluation starts, never replay the entry.
    for (;;) {
      if (expired()) return yield* diagnostic("js", "execution limit exceeded");

      missing = undefined;

      const evaluated = Result.try({
        try: () => vm.evalCode(source, path, EvalFlags.TYPE_MODULE),
        catch: message,
      });

      if (Result.isSuccess(evaluated)) {
        promise = evaluated.success;
        break;
      }

      if (missing === undefined) return yield* diagnostic("js", evaluated.failure);

      sources.set(missing, yield* read(fs, outDir + missing));
    }

    const result = yield* Effect.gen(function* () {
      while (vm.hasPendingJob() || pending.length) {
        if (expired()) return yield* Effect.fail("execution limit exceeded");

        if (vm.hasPendingJob())
          yield* Effect.try({ try: () => vm.executePendingJobs(1024), catch: message });

        const next = MutableList.take(pending);

        if (next === MutableList.Empty) continue;

        const { operation, deferred } = next;
        const value = yield* operation.pipe(Effect.result);

        deferred.handle.dispose();

        yield* Effect.try({
          try: () =>
            vm.withScope(() => {
              if (Result.isFailure(value)) deferred.reject(vm.newError(value.failure.message));
              else deferred.resolve(vm.hostToHandle(value.success));
            }),
          catch: message,
        });
      }

      if (promise.promiseState === 0) return yield* Effect.fail("top-level await is still pending");

      const settled = yield* Effect.tryPromise({
        try: () => vm.resolvePromise(promise),
        catch: message,
      });

      if ("error" in settled) return yield* Effect.fail(settled.error.consume(String));

      settled.value.dispose();
    }).pipe(Effect.result);

    promise.dispose();

    for (const { stream, text } of output) yield* write(text, { stream });

    return Result.isFailure(result) ? yield* diagnostic("js", result.failure) : 0;
  },
  Effect.catchTag("FileSystemError", (error) => diagnostic("js", error.message)),
);
