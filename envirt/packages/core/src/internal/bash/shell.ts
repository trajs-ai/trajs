import { resolve } from "node:path/posix";

import type { Command as ProcessCommand } from "@trajs/env";
import { Data, type Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import type { Services } from "#/internal/process.ts";
import * as Temp from "#/internal/temp.ts";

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

export type Program = Execution<number, never>;

type Control =
  | { readonly kind: "break" | "continue"; levels: number }
  | { readonly kind: "return" | "exit" | "abort"; readonly status: number };

export interface Shell {
  directory: string;
  readonly exported: Set<string>;
  readonly arrays: Map<string, { next: number; entries: Map<number, string> }>;
  readonly variables: Map<string, string>;
  readonly functions: Map<string, Program>;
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
  { directory = "/", environment }: Pick<ProcessCommand, "directory" | "environment"> = {},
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

export const element = (shell: Shell, name: string, index: number) =>
  index === 0 ? shell.variables.get(name) : shell.arrays.get(name)?.entries.get(index);

export const setElement = (shell: Shell, name: string, index: number, text: string) => {
  if (index === 0) {
    shell.variables.set(name, text);

    return;
  }

  let array = shell.arrays.get(name);

  if (!array) {
    array = { next: 0, entries: new Map() };
    shell.arrays.set(name, array);
  }

  array.entries.set(index, text);
  array.next = Math.max(array.next, index + 1);
};

export const assignArray = (
  shell: Shell,
  name: string,
  values: Iterable<string>,
  append: boolean,
) => {
  if (!append) {
    shell.arrays.delete(name);
    shell.variables.delete(name);
  }

  let next = shell.arrays.get(name)?.next ?? Number(shell.variables.has(name));

  for (const text of values) setElement(shell, name, next++, text);
};

export const elements = (shell: Shell, name: string) => {
  const result: Array<string> = [];
  const first = shell.variables.get(name);
  const array = shell.arrays.get(name);

  if (first !== undefined) result.push(first);

  if (array) {
    for (const [, text] of Array.from(array.entries).sort(([a], [b]) => a - b)) result.push(text);
  }

  return result;
};

export const lookup = ({ shell, args }: State, name: string) => {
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
      return args.length ? args.join(shell.variables.get("IFS")?.slice(0, 1) ?? " ") : undefined;
    case "@":
      return args.length ? args.join(" ") : undefined;
  }

  if (/^[1-9]\d*$/.test(name)) return args[Number(name) - 1];

  return shell.variables.get(name);
};

export const value = (state: State, name: string) => lookup(state, name) ?? "";

export const failure = (message: string, code = 1) => diagnostic("bash", message, code);
