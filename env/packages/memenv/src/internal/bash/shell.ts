import { resolve } from "node:path/posix";

import type { FileSystemEnv } from "@trajs/env";
import type { Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import type { Storage } from "#/internal/storage.ts";

export type Lookup<R> = (name: string, state: State) => Command.Run<Services<R>> | undefined;

export type Services<R> = R | FileSystemEnv.FileSystem | Storage;

type Run<R> = ReturnType<Command.Run<Services<R>>>;

export type Execution<R, A = number> = Effect.Effect<
  A,
  Effect.Error<Run<R>>,
  Effect.Services<Run<R>>
>;

export interface State {
  directory: string;
  readonly exported: ReadonlyArray<string>;
  readonly variables: Map<string, string>;
  status: number;
  substitution?: number;
}

export const child = (state: State): State => ({ ...state, variables: new Map(state.variables) });

export const make = (invocation: Command.Invocation): State => ({
  directory: resolve("/", invocation.directory),
  exported: Object.keys(invocation.environment),
  variables: new Map(Object.entries(invocation.environment)),
  status: 0,
});

export const value = (state: State, name: string) => {
  if (name === "?") return String(state.status);

  if (name === "PWD") return state.directory;

  return state.variables.get(name) ?? "";
};

export const failure = (message: string, code = 1) => diagnostic("bash", message, code);
