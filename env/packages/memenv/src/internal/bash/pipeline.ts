import { Deferred, Effect, Queue, Stdio } from "effect";
import type { CommandNode, Pipeline } from "unbash";

import type { Execution } from "#/internal/bash/shell.ts";
import * as Pipe from "#/internal/pipe.ts";

const pipe = Effect.gen(function* () {
  const { stream, sink, queue } = yield* Pipe.output;
  const closed = yield* Deferred.make<void>();

  return {
    stdin: stream,
    stdout: sink,
    end: Queue.end(queue),
    close: Deferred.succeed(closed, undefined),
    awaitClose: Deferred.await(closed),
  };
});

export const pipeline = <R>(
  node: Pipeline,
  command: (stage: CommandNode) => Execution<R>,
): Execution<R> =>
  Effect.gen(function* () {
    const io = yield* Stdio.Stdio;
    const pipes = yield* Effect.forEach(node.operators, () => pipe);

    const statuses = yield* Effect.forEach(
      node.commands,
      (stage, i) => {
        const input = pipes[i - 1];
        const output = pipes[i];

        const run = command(stage).pipe(
          Effect.provideService(Stdio.Stdio, {
            ...io,
            stdin: input?.stdin ?? io.stdin,
            stdout: output?.stdout ?? ((options) => io.stdout(options)),
            stderr: node.operators[i] === "|&" ? output.stdout : (options) => io.stderr(options),
          }),
        );

        const stageExit = output
          ? run.pipe(
              Effect.raceFirst(output.awaitClose.pipe(Effect.as(141))),
              Effect.ensuring(output.end),
            )
          : run;

        return input ? stageExit.pipe(Effect.ensuring(input.close)) : stageExit;
      },
      { concurrency: "unbounded" },
    );

    const code = statuses[statuses.length - 1];

    const negations = node.prefixes.filter((prefix) => prefix.type === "Negation");

    return negations.length % 2 === 0 ? code : Number(code === 0);
  });
