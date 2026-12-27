import { Effect, Queue, Stdio } from "effect";
import type { CommandNode, Pipeline } from "unbash";

import { child, type Program } from "#/internal/bash/shell.ts";
import * as Pipe from "#/internal/pipe.ts";
import { withInput } from "#/internal/stdin.ts";

export const pipeline = (
  node: Pipeline,
  command: (stage: CommandNode, pipeStderr: boolean) => Program,
): Program => {
  if (node.prefixes.some(({ type }) => type === "Time"))
    throw new SyntaxError("unsupported pipeline prefix: time");

  if (node.commands.length !== node.operators.length + 1)
    throw new SyntaxError("expected a command on both sides of a pipe");

  const negate = node.prefixes.length % 2 !== 0;

  const stages = node.commands.map((stage, i) => command(stage, node.operators[i] === "|&"));
  const run = stages.length === 1 ? stages[0] : connect(stages);

  return negate ? (state) => run(state).pipe(Effect.map((code) => Number(code === 0))) : run;
};

const connect = (stages: ReadonlyArray<Program>): Program => {
  const outputs = Pipe.output.pipe(Effect.replicateEffect(stages.length - 1));

  return Effect.fnUntraced(function* (state) {
    const io = yield* Stdio.Stdio;
    const pipes = yield* outputs;

    const statuses = yield* Effect.forEach(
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
          }),
        );

        const stageExit = output
          ? run.pipe(
              Effect.catchIf(
                (error) => error === output.closed,
                () => Effect.succeed(141),
              ),
              Effect.ensuring(Queue.end(output.queue)),
            )
          : run;

        return input ? stageExit.pipe(Effect.ensuring(input.close)) : stageExit;
      },
      { concurrency: "unbounded" },
    );

    return statuses[statuses.length - 1];
  });
};
