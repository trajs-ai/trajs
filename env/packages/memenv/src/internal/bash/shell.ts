import { resolve } from "node:path/posix";

import type { FileSystemEnv } from "@trajs/env";
import { Data, type Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import type { Storage } from "#/internal/storage.ts";

export type Lookup<R> = (
  name: string,
  state: State<R>,
  persist: (name: string) => void,
) => ((invocation: Command.Invocation) => Evaluation<R>) | undefined;

export type Services<R> = R | FileSystemEnv.FileSystemEnv | Storage;

type Run<R> = ReturnType<Command.Run<Services<R>>>;

export type Evaluation<R, A = number, E = EvaluationError> = Effect.Effect<
  A,
  Effect.Error<Run<R>> | E,
  Effect.Services<Run<R>>
>;

export class EvaluationError extends Data.TaggedError("EvaluationError")<{
  readonly message: string;
  readonly status: number;
}> {}

export const unsupported = (feature: string) =>
  new EvaluationError({ message: "unsupported " + feature, status: 2 });

export type Execution<R, A = number, E = EvaluationError> = (
  state: State<R>,
) => Evaluation<R, A, E>;

type Control =
  | { readonly kind: "break" | "continue"; levels: number }
  | { readonly kind: "return" | "exit"; readonly status: number };

export interface State<R> {
  directory: string;
  readonly exported: Set<string>;
  readonly arrays: Map<string, { next: number; entries: Map<number, string> }>;
  readonly variables: Map<string, string>;
  readonly functions: Map<string, Execution<R, number, never>>;
  readonly name: string;
  frame: {
    readonly args: ReadonlyArray<string>;
    readonly inFunction: boolean;
    loops: number;
  };
  control?: Control;
  status: number;
  substitution?: number;
}

export const child = <R>(state: State<R>): State<R> => ({
  ...state,
  exported: new Set(state.exported),
  variables: new Map(state.variables),
  arrays: new Map(
    Array.from(state.arrays, ([name, { next, entries }]) => [
      name,
      { next, entries: new Map(entries) },
    ]),
  ),
  functions: new Map(state.functions),
  frame: { ...state.frame, loops: 0 },
  control: undefined,
});

export const make = <R>(invocation: Command.Invocation): State<R> => ({
  directory: resolve("/", invocation.directory),
  exported: new Set(Object.keys(invocation.environment)),
  variables: new Map(Object.entries(invocation.environment)),
  functions: new Map(),
  arrays: new Map(),
  name: invocation.args[2] ?? "bash",
  frame: { args: invocation.args.slice(3), loops: 0, inFunction: false },
  status: 0,
});

const lookup = <R>(state: State<R>, name: string) => {
  switch (name) {
    case "?":
      return String(state.status);
    case "PWD":
      return state.directory;
    case "0":
      return state.name;
    case "#":
      return String(state.frame.args.length);
    case "*":
      return state.frame.args.join(state.variables.get("IFS")?.slice(0, 1) ?? " ");
    case "@":
      return state.frame.args.join(" ");
  }

  if (/^[1-9]\d*$/.test(name)) return state.frame.args[Number(name) - 1];

  return state.variables.get(name);
};

export const defined = <R>(state: State<R>, name: string) =>
  name === "@" || name === "*" ? state.frame.args.length > 0 : lookup(state, name) !== undefined;

export const value = <R>(state: State<R>, name: string) => lookup(state, name) ?? "";

export const failure = (message: string, code = 1) => diagnostic("bash", message, code);
