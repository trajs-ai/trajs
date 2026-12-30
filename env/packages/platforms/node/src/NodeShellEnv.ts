import { ChildProcess, ChildProcessSpawner, ProcessError, ShellEnv } from "@trajs/env";
import { Effect, Layer, Stream } from "effect";

import * as NodeProcessEnv from "#/NodeProcessEnv.ts";

export const layer: Layer.Layer<ShellEnv.ShellEnv> = Layer.effect(
  ShellEnv.ShellEnv,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    return {
      run: Effect.fnUntraced(
        function* ({ script }) {
          // Node rejects an empty command even in shell mode.
          const child = ChildProcess.make(script || " ", { shell: true, stdin: "ignore" });
          const handle = yield* spawner.spawn(child);

          return yield* Effect.all(
            {
              stdout: handle.stdout.pipe(Stream.decodeText, Stream.mkString),
              stderr: handle.stderr.pipe(Stream.decodeText, Stream.mkString),
              exit: handle.exitStatus,
            },
            { concurrency: "unbounded" },
          );
        },
        Effect.scoped,
        Effect.mapError((error) => ProcessError.failed("shell", error)),
      ),
    } satisfies ShellEnv.ShellEnv;
  }),
).pipe(Layer.provide(NodeProcessEnv.layer));
