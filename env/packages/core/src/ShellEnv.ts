import { Context, Effect, Layer } from "effect";

import * as CommandEnv from "#/CommandEnv.ts";
import { ProcessEnv } from "#/ProcessEnv.ts";
import type { ProcessError } from "#/ProcessError.ts";
import type { ExitStatus } from "#/ProcessTypes.ts";

export interface Command {
  readonly script: string;
}

export interface Result {
  readonly stdout: string;
  readonly stderr: string;
  readonly exit: ExitStatus;
}

export interface ShellEnv {
  readonly run: (command: Command) => Effect.Effect<Result, ProcessError>;
}

export const ShellEnv = Context.Service<ShellEnv, ShellEnv>("@trajs/env/ShellEnv");

export const run = (command: Command): Effect.Effect<Result, ProcessError, ShellEnv> =>
  ShellEnv.use((host) => host.run(command));

export interface LayerOptions {
  readonly program: string;
  readonly args: ReadonlyArray<string>;
  readonly directory?: string;
  readonly environment?: Record<string, string>;
}

export const layerProcessEnv = (
  options: LayerOptions = { program: "sh", args: ["-c"] },
): Layer.Layer<ShellEnv, never, ProcessEnv> =>
  Layer.effect(
    ShellEnv,
    Effect.gen(function* () {
      const host = yield* CommandEnv.CommandEnv;

      return {
        run: Effect.fnUntraced(function* (command) {
          const result = yield* host.run({
            program: options.program,
            args: [...options.args, command.script],
            directory: options.directory,
            environment: options.environment,
          });

          return {
            stdout: new TextDecoder().decode(result.stdout),
            stderr: new TextDecoder().decode(result.stderr),
            exit: result.exit,
          };
        }),
      } satisfies ShellEnv;
    }),
  ).pipe(Layer.provide(CommandEnv.layerProcessEnv));
