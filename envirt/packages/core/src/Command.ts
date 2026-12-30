import { CommandEnv, type ProcessError, type ShellEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

import * as Registry from "#/internal/registry.ts";

export interface Invocation {
  readonly args: ReadonlyArray<string>;
  readonly stdin: string;
  readonly directory?: string;
  readonly environment?: Readonly<Record<string, string>>;
}

export interface Command<R = never> {
  readonly name: string;
  readonly run: (invocation: Invocation) => Effect.Effect<ShellEnv.Result, ProcessError, R>;
}

export const make = <R>(name: string, run: Command<R>["run"]): Command<R> => ({ name, run });

const makeEnv = Effect.fnUntraced(function* <R>(commands: ReadonlyArray<Command<R>>) {
  const host = yield* CommandEnv.CommandEnv;

  if (commands.length === 0) return host;

  const registry = yield* Registry.make(commands);
  const encoder = new TextEncoder();

  return {
    run: (request) =>
      Effect.suspend(() => {
        const run = registry.get(request.program);

        if (run === undefined) return host.run(request);

        return run({
          args: request.args ?? [],
          stdin: "",
          directory: request.directory,
          environment: request.environment,
        }).pipe(
          Effect.map(({ stdout, stderr, exit }) => ({
            stdout: encoder.encode(stdout),
            stderr: encoder.encode(stderr),
            exit,
          })),
        );
      }),
  } satisfies CommandEnv.CommandEnv;
});

export const layer = <R extends ReadonlyArray<unknown>>({
  commands,
}: {
  readonly commands: { readonly [K in keyof R]: Command<R[K]> };
}): Layer.Layer<CommandEnv.CommandEnv, ProcessError, CommandEnv.CommandEnv | R[number]> =>
  Layer.effect(CommandEnv.CommandEnv, makeEnv<R[number]>(commands));
