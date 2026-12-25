import { Effect, Stdio } from "effect";
import type { Assignment, Command, Redirection } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import { redirect } from "#/internal/bash/redirection.ts";
import {
  type Evaluation,
  type Execution,
  failure,
  type Lookup,
  type State,
  value,
} from "#/internal/bash/shell.ts";

interface Binding {
  text: string;
  previous: string | undefined;
  readonly exported: boolean;
}

const restore = <R>(state: State<R>, bindings: ReadonlyMap<string, Binding>) => {
  for (const [name, { previous, exported }] of bindings) {
    if (previous === undefined) state.variables.delete(name);
    else state.variables.set(name, previous);

    if (!exported) state.exported.delete(name);
  }
};

type Assign<R> = (state: State<R>, temporary?: Map<string, Binding>) => Evaluation<R, void>;

const assignment = <R>(
  expand: Expand<R>,
  { name, append, value: word, index }: Assignment,
  temporary: boolean,
): Assign<R> => {
  if (temporary && (index || word.type === "ArrayValue"))
    throw new SyntaxError("unsupported temporary array assignment");

  if (word.type === "ArrayValue") {
    if (index) throw new SyntaxError("unsupported indexed array initializer");

    const elements = word.elements.map((element) => {
      if (/^\[.*\]\+?=/s.test(element.text))
        throw new SyntaxError("unsupported indexed array element: " + element.text);

      return expand.fields(element);
    });

    return Effect.fnUntraced(function* (state) {
      const values = yield* Effect.forEach(elements, (element) => element(state));
      const entries = (append && state.arrays.get(name)?.entries) || new Map<number, string>();

      let next = append
        ? Math.max(state.arrays.get(name)?.next ?? 0, Number(state.variables.has(name)))
        : 0;

      if (!append) state.variables.delete(name);

      for (const fields of values) {
        for (const text of fields) {
          if (next === 0) state.variables.set(name, text);
          else entries.set(next, text);

          next++;
        }
      }

      state.arrays.set(name, { next, entries });
    });
  }

  const scalar = expand.scalar(word);

  if (index) {
    const evaluate = expand.index(index);

    return Effect.fnUntraced(function* (state) {
      const i = yield* evaluate(state);
      const text = yield* scalar(state);
      const array = state.arrays.get(name) ?? { next: 0, entries: new Map<number, string>() };
      const previous = i === 0 ? state.variables.get(name) : array.entries.get(i);
      const assigned = append ? (previous ?? "") + text : text;

      if (i === 0) state.variables.set(name, assigned);
      else array.entries.set(i, assigned);

      array.next = Math.max(array.next, i + 1);
      state.arrays.set(name, array);
    });
  }

  return Effect.fnUntraced(function* (state, bindings) {
    const text = yield* scalar(state);
    const assigned = (append ? value(state, name) : "") + text;

    if (bindings) {
      const binding = bindings.get(name);

      if (binding) binding.text = assigned;
      else
        bindings.set(name, {
          text: assigned,
          previous: state.variables.get(name),
          exported: state.exported.has(name),
        });
    }

    state.variables.set(name, assigned);
  });
};

export const simple = <R>(
  lookup: Lookup<R>,
  expand: Expand<R>,
  node: Command,
  pipeStderr: boolean,
): Execution<R> => {
  const prefix: Array<Assign<R>> = [];
  const redirects: Array<Redirection> = [];
  const words: Array<Execution<R, Iterable<string>>> = [];

  for (const item of node.prefix) {
    if (item.type === "Assignment") prefix.push(assignment(expand, item, !!node.name));
    else redirects.push(item);
  }

  if (node.name) words.push(expand.fields(node.name));

  for (const item of node.suffix) {
    if (item.type === "Word") words.push(expand.fields(item));
    else if (item.type === "Assignment") {
      if (item.index || item.value.type !== "Word")
        throw new SyntaxError("unsupported array assignment");

      if (item.value.parts?.some((part) => part.type === "BraceExpansion"))
        throw new SyntaxError("unsupported brace expansion: " + item.value.text);

      const scalar = expand.scalar(item.value);
      const key = item.name + (item.append ? "+=" : "=");

      words.push((state) => scalar(state).pipe(Effect.map((text) => [key + text])));
    } else redirects.push(item);
  }

  const open = redirect(expand, redirects, pipeStderr);

  return Effect.fnUntraced(function* (state) {
    state.substitution = undefined;

    const fields: Array<string> = [];

    for (const word of words) {
      for (const field of yield* word(state)) fields.push(field);
    }

    const [program, ...args] = fields;
    const temporary = new Map<string, Binding>();

    // Earlier assignments are visible to later ones, but temporary bindings are hidden from redirects.
    try {
      for (const assign of prefix)
        yield* assign(state, program === undefined ? undefined : temporary);
    } finally {
      restore(state, temporary);
    }

    const status = state.substitution ?? 0;

    return yield* open(state, () =>
      program === undefined
        ? Effect.succeed(status)
        : invoke(lookup, state, program, args, temporary),
    );
  });
};

const invoke = Effect.fnUntraced(function* <R>(
  lookup: Lookup<R>,
  state: State<R>,
  program: string,
  args: ReadonlyArray<string>,
  temporary: Map<string, Binding>,
) {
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
