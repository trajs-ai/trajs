import { Context, Effect } from "effect";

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
