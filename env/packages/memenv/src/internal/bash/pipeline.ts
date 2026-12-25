import { Effect, Queue, Stdio } from "effect";
import type { CommandNode, Pipeline } from "unbash";

import { OutputFile } from "#/internal/bash/redirection.ts";
import { child, type Execution } from "#/internal/bash/shell.ts";
import * as Pipe from "#/internal/pipe.ts";
import { withInput } from "#/internal/stdin.ts";

type Stage<R> = Execution<R, number, never>;

export const pipeline = <R>(
  node: Pipeline,
  command: (stage: CommandNode, pipeStderr: boolean) => Stage<R>,
): Stage<R> => {
  for (const { type } of node.prefixes) {
    if (type === "Negation") continue;

    if (type === "Time") throw new SyntaxError("unsupported pipeline prefix: time");

    throw new SyntaxError("unsupported pipeline prefix: " + (type satisfies never));
  }

  if (node.commands.length !== node.operators.length + 1)
    throw new SyntaxError("expected a command on both sides of a pipe");

  const negate = node.prefixes.length % 2 !== 0;

  const pipeStderr = node.operators.map((op) => {
    if (op === "|") return false;

    if (op === "|&") return true;

    throw new SyntaxError("unsupported pipeline operator: " + (op satisfies never));
  });

  const stages = node.commands.map((stage, i) => command(stage, pipeStderr[i] ?? false));

  const run = stages.length === 1 ? stages[0] : connect(stages);

  return negate ? (state) => run(state).pipe(Effect.map((code) => Number(code === 0))) : run;
};

const connect = <R>(stages: ReadonlyArray<Stage<R>>): Stage<R> => {
  const outputs = Pipe.output.pipe(Effect.replicateEffect(stages.length - 1));

  return Effect.fnUntraced(function* (state) {
    const io = yield* Stdio.Stdio;
    const pipes = yield* outputs;

    let code = 0;

    yield* Effect.forEach(
      stages,
      (stage, i) => {
        const input = pipes[i - 1];
        const output = pipes[i];

        const run = stage(child(state)).pipe(
          withInput,
          Effect.provideService(Stdio.Stdio, {
            ...io,
            stdin: input?.stream ?? io.stdin,
            stdout: output?.sink ?? ((options) => io.stdout(options)),
            stderr: (options) => io.stderr(options),
          }),
        );

        const stageExit = output
          ? run.pipe(
              Effect.provideService(OutputFile, undefined),
              Effect.catchIf(
                (error) => error === output.closed,
                () => Effect.void,
              ),
              Effect.ensuring(Queue.end(output.queue)),
            )
          : run.pipe(
              Effect.map((status) => {
                code = status;
              }),
            );

        return input ? stageExit.pipe(Effect.ensuring(input.close)) : stageExit;
      },
      { concurrency: "unbounded", discard: true },
    );

    return code;
  });
};
