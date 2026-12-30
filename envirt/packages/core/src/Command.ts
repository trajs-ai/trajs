import type { ProcessError, ShellEnv } from "@trajs/env";
import type { Effect } from "effect";

export interface Invocation {
  readonly args: ReadonlyArray<string>;
  readonly stdin: string;
  readonly directory?: string;
}

export interface Command<R = never> {
  readonly name: string;
  readonly run: (invocation: Invocation) => Effect.Effect<ShellEnv.Result, ProcessError, R>;
}

export const make = <R>(name: string, run: Command<R>["run"]): Command<R> => ({ name, run });
