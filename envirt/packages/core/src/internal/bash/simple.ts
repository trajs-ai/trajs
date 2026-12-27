import { Effect, Stdio } from "effect";
import type { Assignment, Command, Redirection } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import { redirect } from "#/internal/bash/redirection.ts";
import {
  type Evaluation,
  type Execution,
  failure,
  type Lookup,
  type Shell,
  type State,
  value,
} from "#/internal/bash/shell.ts";

interface Binding {
  text: string;
  previous: string | undefined;
  readonly exported: boolean;
}

const restore = (shell: Shell, bindings: ReadonlyMap<string, Binding>) =>
  Effect.sync(() => {
    for (const [name, { previous, exported }] of bindings) {
      if (previous === undefined) shell.variables.delete(name);
      else shell.variables.set(name, previous);

      if (!exported) shell.exported.delete(name);
    }
  });

type Assign = (state: State, temporary?: Map<string, Binding>) => Evaluation<void>;

const assignment = (
  expand: Expand,
  { name, append, value: word, index }: Assignment,
  temporary: boolean,
): Assign => {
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
      const { shell } = state;
      const values = yield* Effect.forEach(elements, (element) => element(state));
      const entries = (append && shell.arrays.get(name)?.entries) || new Map<number, string>();

      let next = append
        ? Math.max(shell.arrays.get(name)?.next ?? 0, Number(shell.variables.has(name)))
        : 0;

      if (!append) shell.variables.delete(name);

      for (const fields of values) {
        for (const text of fields) {
          if (next === 0) shell.variables.set(name, text);
          else entries.set(next, text);

          next++;
        }
      }

      shell.arrays.set(name, { next, entries });
    });
  }

  const scalar = expand.scalar(word);

  if (index) {
    const evaluate = expand.index(index);

    return Effect.fnUntraced(function* (state) {
      const { shell } = state;
      const i = yield* evaluate(state);
      const text = yield* scalar(state);
      const array = shell.arrays.get(name) ?? { next: 0, entries: new Map<number, string>() };
      const previous = i === 0 ? shell.variables.get(name) : array.entries.get(i);
      const assigned = append ? (previous ?? "") + text : text;

      if (i === 0) shell.variables.set(name, assigned);
      else array.entries.set(i, assigned);

      array.next = Math.max(array.next, i + 1);
      shell.arrays.set(name, array);
    });
  }

  return Effect.fnUntraced(function* (state, bindings) {
    const { shell } = state;
    const text = yield* scalar(state);
    const assigned = (append ? value(state, name) : "") + text;

    if (bindings) {
      const binding = bindings.get(name);

      if (binding) binding.text = assigned;
      else
        bindings.set(name, {
          text: assigned,
          previous: shell.variables.get(name),
          exported: shell.exported.has(name),
        });
    }

    shell.variables.set(name, assigned);
  });
};

export const simple = (
  lookup: Lookup,
  expand: Expand,
  node: Command,
  pipeStderr: boolean,
): Execution => {
  const prefix: Array<Assign> = [];
  const redirects: Array<Redirection> = [];
  const words: Array<Execution<Iterable<string>>> = [];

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

    if (program === undefined) {
      for (const assign of prefix) yield* assign(state);

      const status = state.substitution ?? 0;

      return yield* open(state, () => Effect.succeed(status));
    }

    if (!prefix.length) return yield* open(state, () => invoke(lookup, state, program, args));

    // Earlier assignments are visible to later ones, but temporary bindings are hidden from redirects.
    const temporary = new Map<string, Binding>();
    const reset = restore(state.shell, temporary);

    yield* Effect.forEach(prefix, (assign) => assign(state, temporary), { discard: true }).pipe(
      Effect.ensuring(reset),
    );

    return yield* open(state, () =>
      invoke(lookup, state, program, args, temporary).pipe(Effect.ensuring(reset)),
    );
  });
};

const invoke = Effect.fnUntraced(function* (
  lookup: Lookup,
  state: State,
  program: string,
  args: ReadonlyArray<string>,
  temporary?: Map<string, Binding>,
) {
  const { shell } = state;

  if (temporary) {
    for (const [name, binding] of temporary) {
      binding.previous = shell.variables.get(name);
      shell.variables.set(name, binding.text);
      shell.exported.add(name);
    }
  }

  const run = lookup(program, state, (name) => temporary?.delete(name));

  if (!run) return yield* failure(`${program}: command not found`, 127);

  const io = yield* Stdio.Stdio;
  const environment = new Map<string, string>();

  for (const key of shell.exported) {
    if (shell.variables.has(key) || key === "PWD") environment.set(key, value(state, key));
  }

  return yield* run({
    args,
    directory: shell.directory,
    environment: Object.fromEntries(environment),
  }).pipe(Effect.provideService(Stdio.Stdio, { ...io, args: Effect.succeed(args) }), Effect.scoped);
});
