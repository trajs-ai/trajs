import { Effect } from "effect";
import type { CommandNode, CompoundList, ParsedScript, PipelineNode } from "unbash";

import type * as Command from "#/Command.ts";
import * as Expansion from "#/internal/bash/expansion.ts";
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

export const make = <R>(lookup: Lookup<R>) => {
  const expand = Expansion.make<R>((state, script) => execute(state, script));

  const command = (state: State, node: CommandNode): Execution<R> => {
    switch (node.type) {
      case "Command":
        return redirect(expand, state, node.redirects, simple(lookup, expand, state, node));
      case "Subshell":
        return execute(child(state), node.body);
      case "BraceGroup":
        return execute(state, node.body);
      case "Redirected":
        return redirect(expand, state, node.redirects, command(state, node.command));
      default:
        return failure(`unsupported command: ${node.type}`, 2);
    }
  };

  const step = (state: State, node: PipelineNode) =>
    node.type === "Pipeline"
      ? pipeline(node, (stage) => command(child(state), stage))
      : command(state, node);

  const execute = (state: State, script: ParsedScript | CompoundList): Execution<R> =>
    Effect.gen(function* () {
      for (const { command } of script.commands) {
        if (command.type !== "AndOr") {
          state.status = yield* step(state, command);
          continue;
        }

        for (const [i, node] of command.commands.entries()) {
          const operator = command.operators[i - 1];

          if (
            (operator === "&&" && state.status !== 0) ||
            (operator === "||" && state.status === 0)
          )
            continue;

          state.status = yield* step(state, node);
        }
      }

      return state.status;
    });

  return (invocation: Command.Invocation, script: ParsedScript) =>
    execute(makeState(invocation), script);
};
