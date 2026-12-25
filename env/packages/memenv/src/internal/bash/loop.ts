import { Effect, Iterable } from "effect";
import type { ArithmeticFor, CompoundList, For, While } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import type { Evaluation, State } from "#/internal/bash/shell.ts";

type Loop = For | ArithmeticFor | While;

export const make = <R>(
  { fields, arithmetic }: Expand<R>,
  execute: (state: State, body: CompoundList) => Evaluation<R>,
) => {
  const loop = (state: State, node: Loop, next: Evaluation<R, boolean>): Evaluation<R> =>
    Effect.gen(function* () {
      let status = 0;

      state.frame.loops++;

      try {
        while (yield* next) {
          status = state.control ? state.status : yield* execute(state, node.body);

          const control = state.control;

          if (control) {
            if ("status" in control) return control.status;

            if (--control.levels > 0) return status;

            state.control = undefined;

            if (control.kind === "break") return status;
          }

          if (node.type === "ArithmeticFor" && node.update) yield* arithmetic(state, node.update);
        }

        return status;
      } finally {
        state.frame.loops--;
      }
    });

  return (state: State, node: Loop): Evaluation<R> =>
    Effect.gen(function* () {
      switch (node.type) {
        case "While": {
          const next = execute(state, node.clause).pipe(
            Effect.map((code) => !!state.control || (code === 0) === (node.kind === "while")),
          );

          return yield* loop(state, node, next);
        }

        case "ArithmeticFor": {
          if (node.initialize) yield* arithmetic(state, node.initialize);

          const next = node.test
            ? arithmetic(state, node.test).pipe(Effect.map(Boolean))
            : Effect.succeed(true);

          return yield* loop(state, node, next);
        }

        case "For": {
          const words = node.wordlist
            ? Iterable.flatten(yield* Effect.forEach(node.wordlist, (word) => fields(state, word)))
            : state.frame.args;

          const iterator = words[Symbol.iterator]();

          const advance = Effect.sync(() => {
            const next = iterator.next();

            if (next.done) return false;

            state.variables.set(node.name.value, next.value);

            return true;
          });

          return yield* loop(state, node, advance);
        }
      }
    });
};
