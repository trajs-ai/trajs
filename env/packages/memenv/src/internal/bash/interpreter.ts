import { Effect, Option } from "effect";
import type { CommandNode, CompoundList, ParsedScript, PipelineNode } from "unbash";

import type * as Command from "#/Command.ts";
import { builtins } from "#/internal/bash/builtins.ts";
import * as Condition from "#/internal/bash/condition.ts";
import * as Expansion from "#/internal/bash/expansion.ts";
import * as Loop from "#/internal/bash/loop.ts";
import { pipeline } from "#/internal/bash/pipeline.ts";
import { redirect } from "#/internal/bash/redirection.ts";
import {
  child,
  type Execution,
  failure,
  type Lookup,
  make as makeState,
  type State,
} from "#/internal/bash/shell.ts";
import { simple } from "#/internal/bash/simple.ts";
import { withInput } from "#/internal/stdin.ts";

export const make = <R>(lookup: (name: string) => Command.Run<R> | undefined) => {
  const expand = Expansion.make<R>((state, script) => execute(state, script));
  const condition = Condition.make(expand);
  const loop = Loop.make(expand, (state, body) => execute(state, body));

  const resolve: Lookup<R> = (name, state, persist) => {
    const fn = state.functions.get(name);

    if (!fn) {
      const builtin = builtins.get(name);

      return builtin ? (invocation) => builtin(state, invocation, persist) : lookup(name);
    }

    return ({ args }) =>
      Effect.gen(function* () {
        const previous = state.frame;
        state.frame = { args, loops: 0, inFunction: true };

        try {
          const run =
            fn.body.type === "CompoundList" ? execute(state, fn.body) : command(state, fn.body);

          const status = yield* run;

          if (state.control?.kind === "return") state.control = undefined;

          return status;
        } finally {
          state.frame = previous;
        }
      });
  };

  const command = (state: State, node: CommandNode): Execution<R> =>
    Effect.gen(function* () {
      switch (node.type) {
        case "Command":
          return yield* simple(resolve, expand, state, node);
        case "Subshell":
          return yield* execute(child(state), node.body);
        case "BraceGroup":
          return yield* execute(state, node.body);
        case "Redirected":
          return yield* redirect(expand, state, node.redirects, command(state, node.command));
        case "Function":
          state.functions.set(node.name.value, node);

          return 0;
        case "TestCommand":
          return yield* condition(state, node.expression);
        case "ArithmeticCommand":
          return Number(!(yield* expand.arithmetic(state, node.expression)));
        case "If":
          for (const branch of [node, ...node.elif]) {
            const code = yield* execute(state, branch.clause);

            if (state.control) return code;

            if (code === 0) return yield* execute(state, branch.then);
          }

          return node.else ? yield* execute(state, node.else) : 0;
        case "While":
        case "ArithmeticFor":
        case "For":
          return yield* loop(state, node);
        case "Case": {
          const word = yield* expand.scalar(state, node.word);
          let status = 0;
          let fallthrough = false;

          for (const item of node.items) {
            if (!fallthrough) {
              const match = yield* Effect.findFirst(item.pattern, (pattern) =>
                expand.matches(state, word, pattern),
              );

              if (Option.isNone(match)) continue;
            }

            status = yield* execute(state, item.body);

            if (state.control || !item.terminator || item.terminator === ";;") break;

            fallthrough = item.terminator === ";&";
          }

          return status;
        }

        case "Select":
        case "Coproc":
          return yield* failure(`unsupported command: ${node.type}`, 2);
      }
    }).pipe(
      Effect.catchTags({
        EvaluationError: (error) => {
          if (error.status === 2) state.control = { kind: "exit", status: error.status };

          return failure(error.message, error.status);
        },
        FileSystemError: (error) => failure(error.message),
      }),
    );

  const step = (state: State, node: PipelineNode) =>
    node.type === "Pipeline"
      ? pipeline(node, (stage) => command(node.commands.length === 1 ? state : child(state), stage))
      : command(state, node);

  const execute = (state: State, script: ParsedScript | CompoundList): Execution<R> =>
    Effect.gen(function* () {
      if (!script.commands.length) return 0;

      for (const { command } of script.commands) {
        if (command.type === "AndOr") {
          for (let i = 0; i < command.commands.length && !state.control; i++) {
            const op = command.operators[i - 1];

            if (op === "&&" && state.status !== 0) continue;

            if (op === "||" && state.status === 0) continue;

            state.status = yield* step(state, command.commands[i]);
          }
        } else state.status = yield* step(state, command);

        if (state.control) return "status" in state.control ? state.control.status : state.status;
      }

      return state.status;
    });

  return {
    isBuiltin: (name: string) => builtins.has(name),
    execute: (invocation: Command.Invocation, script: ParsedScript) =>
      Effect.suspend(() => execute(makeState(invocation), script)).pipe(withInput),
  };
};
