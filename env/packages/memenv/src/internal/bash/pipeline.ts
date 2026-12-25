import { Effect, Queue, Stdio } from "effect";
import type { CommandNode, Pipeline } from "unbash";

import { OutputFile } from "#/internal/bash/redirection.ts";
import type { Execution } from "#/internal/bash/shell.ts";
import * as Pipe from "#/internal/pipe.ts";
import { withInput } from "#/internal/stdin.ts";

export const pipeline = <R>(
  node: Pipeline,
  command: (stage: CommandNode) => Execution<R>,
): Execution<R> =>
  Effect.gen(function* () {
    const io = yield* Stdio.Stdio;
    const pipes = yield* Effect.forEach(node.operators, () => Pipe.output);

    let code = 0;

    yield* Effect.forEach(
      node.commands,
      (stage, i) => {
        const input = pipes[i - 1];
        const output = pipes[i];

        const run = command(stage).pipe(
          withInput,
          Effect.provideService(Stdio.Stdio, {
            ...io,
            stdin: input?.stream ?? io.stdin,
            stdout: output?.sink ?? ((options) => io.stdout(options)),
            stderr: node.operators[i] === "|&" ? output.sink : (options) => io.stderr(options),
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

    const negations = node.prefixes.filter((prefix) => prefix.type === "Negation");

    return negations.length % 2 === 0 ? code : Number(code === 0);
  });
