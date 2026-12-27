import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, MutableList, Result } from "effect";
import {
  EvalFlags,
  JSException,
  type JSValueHandle,
  QuickJS,
  type QuickJSOptions,
} from "quickjs-wasi";

import type * as Command from "#/Command.ts";
import { diagnostic, write } from "#/internal/cli.ts";
import * as Guest from "#/internal/guest.ts";
import * as Temp from "#/internal/temp.ts";

declare const WebAssembly: {
  readonly compile: (bytes: Uint8Array) => Promise<WebAssembly.Module>;
};

let wasm: Promise<WebAssembly.Module> | undefined;

const load = () => {
  if (wasm) return wasm;

  const url = new URL(import.meta.resolve("quickjs-wasi/quickjs.wasm"));

  wasm = readFile(url)
    .then((bytes) => WebAssembly.compile(bytes))
    .catch((error) => {
      wasm = undefined;
      throw error;
    });

  return wasm;
};

const message = (cause: unknown) => {
  if (cause instanceof JSException) cause.dispose();

  return String(cause);
};

const create = (moduleLoader: QuickJSOptions["moduleLoader"], interruptHandler: () => boolean) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () =>
        QuickJS.create({
          wasm: await load(),
          memoryLimit: 64 * 1024 * 1024,
          interruptHandler,
          moduleLoader,
        }),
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

const settle = Effect.fnUntraced(function* (
  vm: QuickJS,
  promise: JSValueHandle,
  pending: ReturnType<typeof Guest.install>,
  expired: () => boolean,
) {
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
});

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
    const source = yield* Guest.read(fs, outDir + path);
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
    const pending = Guest.install(vm, fs, directory, Temp.directory(environment), outDir);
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

      sources.set(missing, yield* Guest.read(fs, outDir + missing));
    }

    const result = yield* settle(vm, promise, pending, expired).pipe(
      Effect.ensuring(Effect.sync(() => promise.dispose())),
      Effect.result,
    );

    for (const { stream, text } of output) yield* write(text, { stream });

    return Result.isFailure(result) ? yield* diagnostic("js", result.failure) : 0;
  },
  Effect.catchTag("FileSystemError", (error) => diagnostic("js", error.message)),
);
