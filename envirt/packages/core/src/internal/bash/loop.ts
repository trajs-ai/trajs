import { Effect, Iterable } from "effect";
import type { ArithmeticFor, CompoundList, For, While } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import type { Evaluation, Execution, State } from "#/internal/bash/shell.ts";

type Loop = For | ArithmeticFor | While;

const loop = Effect.fnUntraced(function* (
  state: State,
  body: Evaluation,
  next: Evaluation<boolean>,
  update?: Evaluation<bigint>,
) {
  state.loops++;

  const run = Effect.gen(function* () {
    let status = 0;

    while (yield* next) {
      status = state.control ? state.shell.status : yield* body;

      const control = state.control;

      if (control) {
        if ("status" in control) return control.status;

        if (--control.levels > 0) return status;

        state.control = undefined;

        if (control.kind === "break") return status;
      }

      if (update) yield* update;
    }

    return status;
  });

  return yield* run.pipe(
    Effect.ensuring(
      Effect.sync(() => {
        state.loops--;
      }),
    ),
  );
});

export const make = ({ fields, arithmetic }: Expand, list: (body: CompoundList) => Execution) => {
  return (node: Loop): Execution => {
    const { type } = node;
    const body = list(node.body);

    switch (type) {
      case "While": {
        const clause = list(node.clause);
        const { kind } = node;

        if (kind !== "while" && kind !== "until")
          throw new SyntaxError("unsupported loop: " + (kind satisfies never));

        const success = kind === "while";

        return (state) => {
          const next = clause(state).pipe(
            Effect.map((code) => !!state.control || (code === 0) === success),
          );

          return loop(state, body(state), next);
        };
      }

      case "ArithmeticFor": {
        const initialize = node.initialize && arithmetic(node.initialize);
        const test = node.test && arithmetic(node.test);
        const update = node.update && arithmetic(node.update);

        return Effect.fnUntraced(function* (state) {
          if (initialize) yield* initialize(state);

          const next = test ? test(state).pipe(Effect.map(Boolean)) : Effect.succeed(true);

          return yield* loop(state, body(state), next, update?.(state));
        });
      }

      case "For": {
        const name = node.name.value;

        if (node.name.parts || !/^[a-zA-Z_]\w*$/.test(name))
          throw new SyntaxError("invalid loop variable: " + node.name.text);

        const words = node.wordlist?.map(fields);

        return Effect.fnUntraced(function* (state) {
          const values = words
            ? Iterable.flatten(yield* Effect.forEach(words, (word) => word(state)))
            : state.args;

          const iterator = values[Symbol.iterator]();

          const advance = Effect.sync(() => {
            const next = iterator.next();

            if (next.done) return false;

            state.shell.variables.set(name, next.value);

            return true;
          });

          return yield* loop(state, body(state), advance);
        });
      }
    }

    throw new SyntaxError("unsupported loop: " + (type satisfies never));
  };
};
