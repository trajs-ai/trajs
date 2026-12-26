import type { FileSystemError, ProcessEnv } from "@trajs/env";
import { type Context, type Effect, type Scope, Stdio, Stream } from "effect";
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
