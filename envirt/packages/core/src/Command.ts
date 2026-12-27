import { fileURLToPath } from "node:url";

import { FileSystemEnv, FileSystemError, type ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope, type Stdio, type Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { EnvirtError } from "#/EnvirtError.ts";
import * as Cli from "#/internal/cli.ts";
import * as internal from "#/internal/command.ts";
import { js } from "#/internal/js.ts";
import { typescript } from "#/internal/ts.ts";

export interface Invocation {
  readonly args: ReadonlyArray<string>;
  readonly directory: string;
  readonly environment: Readonly<Record<string, string>>;
}

export type Run<R = never> = (
  invocation: Invocation,
) => Effect.Effect<
  number,
  PlatformError | FileSystemError | ProcessEnv.ProcessError | EnvirtError,
  Stdio.Stdio | Scope.Scope | R
>;

export interface Command<R = never> {
  readonly name: string;
  readonly run: Run<R>;
}

export const make = <
  const Dependencies extends ReadonlyArray<Context.Key<unknown, unknown>> = readonly [],
>(
  name: string,
  options: {
    readonly dependencies?: Dependencies | undefined;
    readonly run: Run<NoInfer<Context.Service.Identifier<Dependencies[number]>>>;
  },
): Command<Context.Service.Identifier<Dependencies[number]>> => ({
  name,
  run: options.run,
});

export class Wasi extends Context.Service<
  Wasi,
  {
    readonly run: (
      name: string,
      path: string,
      invocation: Invocation,
    ) => Effect.Effect<number, PlatformError | ProcessEnv.ProcessError, Stdio.Stdio | Scope.Scope>;
  }
>()("@trajs/envirt/Command/Wasi") {}

const executable = (
  name: string,
  path: () => string,
): Command<Wasi | FileSystemEnv.FileSystemEnv> =>
  make(name, {
    dependencies: [Wasi, FileSystemEnv.FileSystemEnv],
    run: Effect.fnUntraced(function* (invocation) {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      if ((yield* fs.stat(invocation.directory)).type !== "directory")
        return yield* FileSystemError.typeMismatch(invocation.directory, "directory");

      const wasi = yield* Wasi;

      return yield* wasi.run(name, path(), invocation);
    }),
  });

export const wasm = (name: string, path: string) => executable(name, () => path);

export const write: <E = never, R = never>(
  data: string | Uint8Array | Stream.Stream<string | Uint8Array, E, R>,
  options?: { readonly stream?: "stdout" | "stderr" | undefined },
) => Effect.Effect<void, PlatformError | E, Stdio.Stdio | R> = Cli.write;

const bundled = (name: string, module = name) =>
  executable(name, () => fileURLToPath(new URL(`../wasm/${module}.wasm`, import.meta.url)));

const uutils = (name: "cut" | "sort" | "uniq"): Command<Wasi | FileSystemEnv.FileSystemEnv> => {
  const command = bundled(name, "coreutils");

  return { name, run: (invocation) => command.run(internal.operands(name, invocation)) };
};

const tsc = executable("tsc", () =>
  fileURLToPath(import.meta.resolve("@typescript/typescript-wasip1-wasm/lib/tsc.wasm")),
);

export const coreutils: ReadonlyArray<Command<Wasi | FileSystemEnv.FileSystemEnv>> = [
  make("head", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.slice("head") }),
  make("tail", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.slice("tail") }),
  make("wc", { dependencies: [FileSystemEnv.FileSystemEnv], run: internal.wc }),
  uutils("cut"),
  uutils("sort"),
  bundled("tr", "coreutils"),
  uutils("uniq"),
  bundled("diff", "diffutils"),
  bundled("grep"),
  bundled("rg"),
  bundled("sed"),
  tsc,
  make("ts", { dependencies: [Wasi, FileSystemEnv.FileSystemEnv], run: typescript(tsc.run) }),
  make("js", { dependencies: [FileSystemEnv.FileSystemEnv], run: js }),
];
