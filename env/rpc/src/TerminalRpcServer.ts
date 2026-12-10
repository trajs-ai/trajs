import * as TerminalEnv from "@trajs/env/TerminalEnv";
import { Effect, Exit, Layer, Scope, Stream } from "effect";
import { RpcGroup, RpcServer } from "effect/rpc";

import { toRpc } from "#/internal/terminal-rpc-error.ts";
import * as internal from "#/internal/terminal-rpc.ts";

interface Spawned {
  readonly scope: Scope.Closeable;
  readonly process: TerminalEnv.Process;
}

// The handlers answer for a process that outlives the request that spawned it,
// so the layer keeps one scope per process and closes it when the client does.
const handlers = Effect.gen(function* () {
  const terminal = yield* TerminalEnv.Terminal;
  const spawned = new Map<string, Spawned>();
  let next = 0;

  const processOf = (id: string): Effect.Effect<TerminalEnv.Process, TerminalEnv.TerminalError> => {
    const entry = spawned.get(id);

    if (entry !== undefined) {
      return Effect.succeed(entry.process);
    }

    return Effect.fail(TerminalEnv.TerminalError.failed(id, `No such process: '${id}'`));
  };

  yield* Effect.addFinalizer(() =>
    Effect.forEach(spawned.values(), (entry) => Scope.close(entry.scope, Exit.void), {
      discard: true,
    }),
  );

  return {
    spawn: ({ command }) =>
      Effect.gen(function* () {
        const scope = yield* Scope.make();

        const process = yield* terminal
          .spawn(command)
          .pipe(Effect.provideService(Scope.Scope, scope));

        const id = String(next++);

        spawned.set(id, { scope, process });

        return { id };
      }).pipe(Effect.mapError(toRpc)),
    stdout: ({ id }) =>
      processOf(id).pipe(
        Effect.map((process) => process.stdout),
        Stream.unwrap,
        Stream.mapError(toRpc),
      ),
    stderr: ({ id }) =>
      processOf(id).pipe(
        Effect.map((process) => process.stderr),
        Stream.unwrap,
        Stream.mapError(toRpc),
      ),
    stdin: ({ id, data }) =>
      processOf(id).pipe(
        Effect.flatMap((process) => Stream.run(Stream.make(data), process.stdin)),
        Effect.mapError(toRpc),
      ),
    exit: ({ id }) =>
      processOf(id).pipe(
        Effect.flatMap((process) => process.exit),
        Effect.mapError(toRpc),
      ),
    kill: ({ id, options }) =>
      processOf(id).pipe(
        Effect.flatMap((process) => process.kill(options)),
        Effect.mapError(toRpc),
      ),
    close: ({ id }) =>
      Effect.gen(function* () {
        const entry = spawned.get(id);

        if (entry !== undefined) {
          spawned.delete(id);
          yield* Scope.close(entry.scope, Exit.void);
        }
      }),
  } satisfies RpcGroup.HandlersFrom<internal.Rpcs>;
});

export const layer: Layer.Layer<never, never, RpcServer.Protocol | TerminalEnv.Terminal> =
  RpcServer.layer(internal.terminalRpc).pipe(Layer.provide(internal.terminalRpc.toLayer(handlers)));
