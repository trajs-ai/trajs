import type { SandboxOperations } from "@alchemy.run/e2b";
import { PtyEnv } from "@trajs/env";
import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Data, Effect, Layer, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";

import * as internal from "#/internal/pty-error.ts";
import { inSandbox, inSandboxScope, inSandboxStream } from "#/internal/sandbox.ts";

const Exit = Data.taggedEnum<PtyEnv.Exit>();

const defaultSize = { columns: 80, rows: 24 };

const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

// E2B runs a terminal's command with `bash -l -c`, so the argv becomes a shell line.
const commandLine = (command: PtyEnv.Command): string =>
  [command.program, ...(command.args ?? [])].map(quoted).join(" ");

const make = (sandbox: SandboxOperations, runtime: BaseRuntimeContext): PtyEnv.PtyEnv => ({
  open: (command) =>
    Effect.gen(function* () {
      const failed = internal.errorOf(command.program);

      const size = command.size ?? defaultSize;

      const started = sandbox.pty.open({
        cols: size.columns,
        rows: size.rows,
        command: commandLine(command),
        cwd: command.directory,
        env: command.environment,
      });

      const terminal = yield* inSandboxScope(runtime, started).pipe(Effect.mapError(failed));

      yield* Effect.addFinalizer(() => inSandbox(runtime, terminal.kill()).pipe(Effect.ignore));

      return {
        output: inSandboxStream(runtime, terminal.output).pipe(Stream.mapError(failed)),
        input: Sink.forEach((data: Uint8Array) =>
          inSandbox(runtime, terminal.write(data)).pipe(Effect.mapError(failed)),
        ),
        resize: (size) =>
          inSandbox(runtime, terminal.resize({ cols: size.columns, rows: size.rows })).pipe(
            Effect.mapError(failed),
          ),
        exit: inSandbox(runtime, terminal.wait).pipe(
          Effect.mapError(failed),
          Effect.map(({ exitCode }): PtyEnv.Exit =>
            Exit.Exited({ code: ChildProcessSpawner.ExitCode(exitCode) }),
          ),
        ),
        // E2B takes no signal, so killing the terminal ends the command.
        kill: () => inSandbox(runtime, terminal.kill()).pipe(Effect.mapError(failed)),
      };
    }),
});

export const layer = (
  sandbox: SandboxOperations,
): Layer.Layer<PtyEnv.PtyEnv, never, RuntimeContext> =>
  Layer.effect(
    PtyEnv.PtyEnv,
    Effect.map(RuntimeContext, (runtime) => make(sandbox, runtime)),
  );
