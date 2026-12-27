import { resolve } from "node:path/posix";

import type { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Data, type Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import * as Temp from "#/internal/temp.ts";

export type Lookup = (
  name: string,
  state: State,
  persist: (name: string) => void,
) => ((invocation: Command.Invocation) => Evaluation) | undefined;

export type Services =
  | FileSystemEnv.FileSystemEnv
  | FileHandleEnv.FileHandleEnv
  | ProcessEnv.ProcessEnv;

type Run = ReturnType<Command.Run<Services>>;

export type Evaluation<A = number, E = EvaluationError> = Effect.Effect<
  A,
  Effect.Error<Run> | E,
  Effect.Services<Run>
>;

export class EvaluationError extends Data.TaggedError("EvaluationError")<{
  readonly message: string;
  readonly status: number;
}> {}

export const unsupported = (feature: string) =>
  new EvaluationError({ message: "unsupported " + feature, status: 2 });

export type Execution<A = number, E = EvaluationError> = (state: State) => Evaluation<A, E>;

type Control =
  | { readonly kind: "break" | "continue"; levels: number }
  | { readonly kind: "return" | "exit" | "abort"; readonly status: number };

export interface Shell {
  directory: string;
  readonly exported: Set<string>;
  readonly arrays: Map<string, { next: number; entries: Map<number, string> }>;
  readonly variables: Map<string, string>;
  readonly functions: Map<string, Execution<number, never>>;
  readonly name: string;
  readonly args: ReadonlyArray<string>;
  status: number;
  exited: boolean;
}

export interface State {
  readonly shell: Shell;
  readonly args: ReadonlyArray<string>;
  readonly inFunction: boolean;
  loops: number;
  control?: Control;
  substitution?: number;
}

export const child = ({ shell, args, inFunction }: State): State => ({
  shell: {
    ...shell,
    exported: new Set(shell.exported),
    variables: new Map(shell.variables),
    arrays: new Map(
      Array.from(shell.arrays, ([name, { next, entries }]) => [
        name,
        { next, entries: new Map(entries) },
      ]),
    ),
    functions: new Map(shell.functions),
  },
  args,
  inFunction,
  loops: 0,
});

export const make = (
  { directory = "/", environment }: Pick<ProcessEnv.Command, "directory" | "environment"> = {},
  name = "bash",
  args: ReadonlyArray<string> = [],
): Shell => {
  const variables = new Map(Object.entries(Temp.environment(environment)));

  return {
    directory: resolve("/", directory),
    exported: new Set(variables.keys()),
    variables,
    functions: new Map(),
    arrays: new Map(),
    name,
    args,
    status: 0,
    exited: false,
  };
};

const lookup = ({ shell, args }: State, name: string) => {
  switch (name) {
    case "?":
      return String(shell.status);
    case "PWD":
      return shell.directory;
    case "0":
      return shell.name;
    case "#":
      return String(args.length);
    case "*":
      return args.join(shell.variables.get("IFS")?.slice(0, 1) ?? " ");
    case "@":
      return args.join(" ");
  }

  if (/^[1-9]\d*$/.test(name)) return args[Number(name) - 1];

  return shell.variables.get(name);
};

export const defined = (state: State, name: string) =>
  name === "@" || name === "*" ? state.args.length > 0 : lookup(state, name) !== undefined;

export const value = (state: State, name: string) => lookup(state, name) ?? "";

export const failure = (message: string, code = 1) => diagnostic("bash", message, code);
