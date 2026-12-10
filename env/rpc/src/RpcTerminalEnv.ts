import * as TerminalEnv from "@trajs/env/TerminalEnv";
import { Bytes, Duration, Effect, Formatter, Layer, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";

import { errorOf } from "#/internal/terminal-rpc-error.ts";
import type * as internal from "#/internal/terminal-rpc.ts";
import { Client } from "#/TerminalRpcClient.ts";

const toCommand = (command: TerminalEnv.Command): internal.Command => ({
  program: command.program,
  args: command.args === undefined ? undefined : [...command.args],
  directory: command.directory,
  environment: command.environment,
  pty: command.pty,
});

// A remote kill waits on a duration the wire states as a duration, so an input
// the duration module cannot read fails before the request leaves.
const toKillOptions = (
  program: string,
  options: ChildProcess.KillOptions,
): Effect.Effect<internal.KillOptions, TerminalEnv.TerminalError> =>
  Effect.gen(function* () {
    const input = options.forceKillAfter;

    if (input === undefined) {
      return { killSignal: options.killSignal, forceKillAfter: undefined };
    }

    const forceKillAfter = yield* Effect.fromOption(Duration.fromInput(input)).pipe(
      Effect.mapError(() =>
        TerminalEnv.TerminalError.failed(program, `Invalid duration: ${Formatter.format(input)}`),
      ),
    );

    return { killSignal: options.killSignal, forceKillAfter };
  });

export const layer: Layer.Layer<TerminalEnv.Terminal, never, Client> = Layer.effect(
  TerminalEnv.Terminal,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      spawn: (command) =>
        Effect.gen(function* () {
          const failed = errorOf(command.program);

          const { id } = yield* client
            .spawn({ command: toCommand(command) })
            .pipe(Effect.mapError(failed));

          // The server keeps the process until the caller's scope ends.
          yield* Effect.addFinalizer(() => client.close({ id }).pipe(Effect.ignore));

          return {
            stdout: client.stdout({ id }).pipe(Stream.mapError(failed)),
            stderr: client.stderr({ id }).pipe(Stream.mapError(failed)),
            // The sink's input ends when it ends, so one request carries it all
            // and closes it.
            stdin: Sink.collect<Uint8Array>().pipe(
              Sink.mapEffect((chunks) =>
                client.stdin({ id, data: Bytes.concat(chunks) }).pipe(Effect.mapError(failed)),
              ),
            ),
            exit: client.exit({ id }).pipe(Effect.mapError(failed)),
            kill: (options) =>
              Effect.gen(function* () {
                const wire =
                  options === undefined
                    ? undefined
                    : yield* toKillOptions(command.program, options);

                return yield* client.kill({ id, options: wire }).pipe(Effect.mapError(failed));
              }),
          };
        }),
    };
  }),
);
