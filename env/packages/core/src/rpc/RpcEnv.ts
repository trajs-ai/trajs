import { Effect, Layer } from "effect";

import { CommandEnv } from "#/CommandEnv.ts";
import { ProcessEnv } from "#/ProcessEnv.ts";
import { ProcessError } from "#/ProcessError.ts";
import { PtyEnv, PtyError } from "#/PtyEnv.ts";
import { ShellEnv } from "#/ShellEnv.ts";

const unavailable = "RPC transport is not implemented";

export const layer: (
  url: string,
) => Layer.Layer<CommandEnv | ShellEnv | ProcessEnv | PtyEnv> = () =>
  Layer.mergeAll(
    Layer.succeed(CommandEnv, {
      run: ({ program }) => Effect.fail(ProcessError.unavailable(program, unavailable)),
    }),
    Layer.succeed(ShellEnv, {
      run: () => Effect.fail(ProcessError.unavailable("shell", unavailable)),
    }),
    Layer.succeed(ProcessEnv, {
      spawn: ({ program }) => Effect.fail(ProcessError.unavailable(program, unavailable)),
    }),
    Layer.succeed(PtyEnv, {
      open: ({ program }) => Effect.fail(PtyError.unavailable(program, unavailable)),
    }),
  );
