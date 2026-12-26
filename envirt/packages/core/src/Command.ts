import { FileSystemEnv, FileSystemError, type ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope, Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { EnvirtError } from "#/EnvirtError.ts";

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

export const wasm = (name: string, path: string): Command<Wasi | FileSystemEnv.FileSystemEnv> =>
  make(name, {
    dependencies: [Wasi, FileSystemEnv.FileSystemEnv],
    run: Effect.fnUntraced(function* (invocation) {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      if ((yield* fs.stat(invocation.directory)).type !== "directory")
        return yield* FileSystemError.typeMismatch(invocation.directory, "directory");

      const wasi = yield* Wasi;

      return yield* wasi.run(name, path, invocation);
    }),
  });

export const write = <E = never, R = never>(
  data: string | Uint8Array | Stream.Stream<string | Uint8Array, E, R>,
  options?: {
    readonly stream?: "stdout" | "stderr" | undefined;
  },
): Effect.Effect<void, PlatformError | E, Stdio.Stdio | R> =>
  Stdio.Stdio.use((io) => {
    const output = io[options?.stream ?? "stdout"]({ endOnDone: false });

    return (Stream.isStream(data) ? data : Stream.make(data)).pipe(Stream.run(output));
  });
