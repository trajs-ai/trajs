import { Effect, Stdio } from "effect";
import type { Command } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import { redirect } from "#/internal/bash/redirection.ts";
import {
  type Evaluation,
  failure,
  type Lookup,
  type State,
  unsupported,
  value,
} from "#/internal/bash/shell.ts";

interface Binding {
  text: string;
  previous: string | undefined;
  readonly exported: boolean;
}

const restore = (state: State, bindings: ReadonlyMap<string, Binding>) => {
  for (const [name, { previous, exported }] of bindings) {
    if (previous === undefined) state.variables.delete(name);
    else state.variables.set(name, previous);

    if (!exported) state.exported.delete(name);
  }
};

export const simple = <R>(
  lookup: Lookup<R>,
  expand: Expand<R>,
  state: State,
  node: Command,
): Evaluation<R> =>
  Effect.gen(function* () {
    state.substitution = undefined;

    const words = node.name ? [node.name, ...node.args] : [];
    const fields: Array<string> = [];

    for (const word of words) {
      if (word.type === "Word") {
        for (const field of yield* expand.fields(state, word)) fields.push(field);
      } else if (word.value.type === "Word" && !word.index) {
        const text = yield* expand.scalar(state, word.value);

        fields.push(word.name + (word.append ? "+=" : "=") + text);
      } else return yield* unsupported("array assignment");
    }

    const [program, ...args] = fields;
    const temporary = new Map<string, Binding>();

    // Earlier assignments are visible to later ones, but temporary bindings are hidden from redirects.
    try {
      for (const item of node.prefix) {
        if (item.type !== "Assignment") continue;

        if (item.value.type !== "Word" || item.index) return yield* unsupported("array assignment");

        const text = yield* expand.scalar(state, item.value);
        const name = item.name;
        const assigned = (item.append ? value(state, name) : "") + text;

        if (program !== undefined) {
          const binding = temporary.get(name);

          if (binding) binding.text = assigned;
          else
            temporary.set(name, {
              text: assigned,
              previous: state.variables.get(name),
              exported: state.exported.has(name),
            });
        }

        state.variables.set(name, assigned);
      }
    } finally {
      restore(state, temporary);
    }

    const run =
      program === undefined
        ? Effect.succeed(state.substitution ?? 0)
        : invoke(lookup, state, program, args, temporary);

    return yield* redirect(expand, state, node.redirects, run);
  });

const invoke = <R>(
  lookup: Lookup<R>,
  state: State,
  program: string,
  args: ReadonlyArray<string>,
  temporary: Map<string, Binding>,
): Evaluation<R> =>
  Effect.gen(function* () {
    for (const [name, binding] of temporary) {
      binding.previous = state.variables.get(name);
      state.variables.set(name, binding.text);
      state.exported.add(name);
    }

    try {
      const run = lookup(program, state, (name) => temporary.delete(name));

      if (!run) return yield* failure(`${program}: command not found`, 127);

      const io = yield* Stdio.Stdio;
      const environment = new Map<string, string>();

      for (const key of state.exported) {
        if (state.variables.has(key) || key === "PWD") environment.set(key, value(state, key));
      }

      return yield* run({
        args,
        directory: state.directory,
        environment: Object.fromEntries(environment),
      }).pipe(
        Effect.provideService(Stdio.Stdio, { ...io, args: Effect.succeed(args) }),
        Effect.scoped,
      );
    } finally {
      restore(state, temporary);
    }
  });
