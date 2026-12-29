import { Context, Effect, Schema } from "effect";

import type { ProcessError } from "#/ProcessError.ts";
import { type Command, ExitStatus } from "#/ProcessTypes.ts";

export const Result = Schema.Struct({
  stdout: Schema.Uint8Array,
  stderr: Schema.Uint8Array,
  exit: ExitStatus,
});

export type Result = typeof Result.Type;

export interface CommandEnv {
  readonly run: (command: Command) => Effect.Effect<Result, ProcessError>;
}

export const CommandEnv = Context.Service<CommandEnv, CommandEnv>("@trajs/env/CommandEnv");

export const run = (command: Command): Effect.Effect<Result, ProcessError, CommandEnv> =>
  CommandEnv.use((host) => host.run(command));
