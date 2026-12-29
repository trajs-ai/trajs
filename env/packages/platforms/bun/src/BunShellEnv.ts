import { ExitStatus, ProcessError, ShellEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

export const layer: Layer.Layer<ShellEnv.ShellEnv> = Layer.succeed(ShellEnv.ShellEnv, {
  run: ({ script }) =>
    Effect.tryPromise({
      try: async () => {
        const { stdout, stderr, exitCode } = await Bun.$`${{ raw: script }}`.quiet().nothrow();

        return {
          stdout: stdout.toString(),
          stderr: stderr.toString(),
          exit: ExitStatus.cases.ReportedCode.make({ code: exitCode }),
        };
      },
      catch: (cause) => ProcessError.failed("shell", cause),
    }),
});
