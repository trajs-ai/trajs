import { Context, Effect, Layer, Schema, Stream } from "effect";

import { ProcessEnv } from "#/ProcessEnv.ts";
import type { ProcessError } from "#/ProcessError.ts";
import { type Command, ExitStatus } from "#/ProcessTypes.ts";

export const Result = Schema.Struct({
  stdout: Schema.Uint8Array,
  stderr: Schema.Uint8Array,
  exit: ExitStatus,
});

export type Result = typeof Result.Type;

export interface CommandEnv {
  readonly run: (command: Command) => Effect.Effect<Result, ProcessError>;
}

export const CommandEnv = Context.Service<CommandEnv, CommandEnv>("@trajs/env/CommandEnv");

export const run = (command: Command): Effect.Effect<Result, ProcessError, CommandEnv> =>
  CommandEnv.use((host) => host.run(command));

export const layerProcessEnv: Layer.Layer<CommandEnv, never, ProcessEnv> = Layer.effect(
  CommandEnv,
  Effect.gen(function* () {
    const host = yield* ProcessEnv;

    return {
      run: Effect.fnUntraced(function* (command) {
        const process = yield* host.spawn(command);

        const [stdout, stderr, exit] = yield* Effect.all(
          [
            process.stdout.pipe(Stream.mkUint8Array),
            process.stderr.pipe(Stream.mkUint8Array),
            process.exit,
            Stream.run(Stream.empty, process.stdin),
          ],
          { concurrency: "unbounded" },
        );

        return { stdout, stderr, exit };
      }, Effect.scoped),
    };
  }),
);
