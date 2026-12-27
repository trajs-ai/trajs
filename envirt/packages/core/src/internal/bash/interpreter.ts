import { Effect, Option } from "effect";
import {
  type CaseTerminator,
  type CommandNode,
  type CompoundList,
  parse,
  type ParsedScript,
  type PipelineNode,
  type Statement,
} from "unbash";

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
  type Services,
  type Shell,
  type State,
} from "#/internal/bash/shell.ts";
import { simple } from "#/internal/bash/simple.ts";
import { withInput } from "#/internal/stdin.ts";

type Program = Execution<number, never>;

const continuation = (terminator: CaseTerminator | undefined) => {
  switch (terminator) {
    case undefined:
    case ";;":
      return "stop";
    case ";&":
      return "fallthrough";
    case ";;&":
      return "match";
  }

  throw new SyntaxError("unsupported case terminator: " + (terminator satisfies never));
};

export const make = (lookup: (name: string) => Command.Run<Services> | undefined) => {
  const expand = Expansion.make((script) => list(script));
  const condition = Condition.make(expand);
  const loop = Loop.make(expand, (body) => list(body));

  const resolve: Lookup = (name, state, persist) => {
    const fn = state.shell.functions.get(name);

    if (!fn) {
      const builtin = builtins.get(name);

      return builtin ? (invocation) => builtin(state, invocation, persist) : lookup(name);
    }

    return Effect.fnUntraced(function* ({ args }) {
      const frame: State = { shell: state.shell, args, inFunction: true, loops: 0 };
      const status = yield* fn(frame);

      if (frame.control?.kind !== "return") state.control = frame.control;

      return status;
    });
  };

  const compile = (node: CommandNode, pipeStderr: boolean): Execution => {
    if (node.type === "Command") return simple(resolve, expand, node, pipeStderr);

    if (node.type === "Redirected" || pipeStderr) {
      const { command: inner, redirects } =
        node.type === "Redirected" ? node : { command: node, redirects: [] };

      const open = redirect(expand, redirects, pipeStderr);
      const run = command(inner);

      return (state) => open(state, run);
    }

    const { type } = node;

    switch (type) {
      case "Subshell": {
        const body = list(node.body);

        return (state) => body(child(state));
      }

      case "BraceGroup":
        return list(node.body);
      case "Function": {
        const { name, body } = node;

        if (name.parts || name.text !== name.value)
          throw new SyntaxError("unsupported function name: " + name.text);

        const key = name.value;
        const run = body.type === "CompoundList" ? list(body) : command(body);

        return (state) =>
          Effect.sync(() => {
            state.shell.functions.set(key, run);

            return 0;
          });
      }

      case "TestCommand":
        return condition(node.expression);
      case "ArithmeticCommand": {
        const evaluate = expand.arithmetic(node.expression);

        return (state) => evaluate(state).pipe(Effect.map((n) => Number(!n)));
      }

      case "If": {
        const branches = [node, ...node.elif].map((branch) => ({
          clause: list(branch.clause),
          body: list(branch.then),
        }));

        const otherwise = node.else && list(node.else);

        return Effect.fnUntraced(function* (state) {
          for (const branch of branches) {
            const code = yield* branch.clause(state);

            if (state.control) return code;

            if (code === 0) return yield* branch.body(state);
          }

          return otherwise ? yield* otherwise(state) : 0;
        });
      }

      case "While":
      case "ArithmeticFor":
      case "For":
        return loop(node);
      case "Case": {
        const word = expand.scalar(node.word);

        const items = node.items.map(({ pattern, body, terminator }) => ({
          patterns: pattern.map(expand.matches),
          run: list(body),
          next: continuation(terminator),
        }));

        return Effect.fnUntraced(function* (state) {
          const text = yield* word(state);
          let status = 0;
          let fallthrough = false;

          for (const item of items) {
            if (!fallthrough) {
              const match = yield* Effect.findFirst(item.patterns, (pattern) =>
                pattern(state, text),
              );

              if (Option.isNone(match)) continue;
            }

            status = yield* item.run(state);

            if (state.control || item.next === "stop") break;

            fallthrough = item.next === "fallthrough";
          }

          return status;
        });
      }

      case "Select":
      case "Coproc":
        throw new SyntaxError("unsupported command: " + type);
    }

    throw new SyntaxError("unsupported command: " + (type satisfies never));
  };

  const command = (node: CommandNode, pipeStderr = false): Program => {
    const run = compile(node, pipeStderr);

    return (state) =>
      run(state).pipe(
        Effect.catchTags({
          EvaluationError: (error) => {
            if (error.status === 2) state.control = { kind: "abort", status: error.status };

            return failure(error.message, error.status);
          },
          FileSystemError: (error) => failure(error.message),
        }),
      );
  };

  const step = (node: PipelineNode): Program =>
    node.type === "Pipeline" ? pipeline(node, command) : command(node);

  const statement = ({ background, command }: Statement) => {
    if (background) throw new SyntaxError("unsupported background command");

    if (command.type !== "AndOr") return [{ run: step(command), success: undefined }];

    if (command.commands.length !== command.operators.length + 1)
      throw new SyntaxError("expected a command on both sides of && or ||");

    return command.commands.map((node, i) => {
      const run = step(node);

      if (i === 0) return { run, success: undefined };

      const op = command.operators[i - 1];

      if (op === "&&") return { run, success: true };

      if (op === "||") return { run, success: false };

      throw new SyntaxError("unsupported logical operator: " + (op satisfies never));
    });
  };

  const list = (script: ParsedScript | CompoundList, topLevel = false): Program => {
    if (script.type === "Script" && script.errors?.length)
      throw new SyntaxError(script.errors[0].message);

    const steps = script.commands.flatMap(statement);

    if (!steps.length) return (state) => Effect.succeed(topLevel ? state.shell.status : 0);

    return Effect.fnUntraced(function* (state) {
      const { shell } = state;

      for (const { run, success } of steps) {
        if (success !== undefined && (shell.status === 0) !== success) continue;

        shell.status = yield* run(state);

        if (state.control) return "status" in state.control ? state.control.status : shell.status;
      }

      return shell.status;
    });
  };

  const evaluate = Effect.fnUntraced(function* (shell: Shell, source: string) {
    const state: State = { shell, args: shell.args, loops: 0, inFunction: false };

    shell.status = yield* Effect.try(() => list(parse(source), true)).pipe(
      Effect.matchEffect({
        onFailure: (error) => failure(String(error.cause), 2),
        onSuccess: (run) => run(state).pipe(withInput),
      }),
    );
    shell.exited = state.control?.kind === "exit";

    return shell.status;
  });

  return { isBuiltin: (name: string) => builtins.has(name), evaluate };
};
