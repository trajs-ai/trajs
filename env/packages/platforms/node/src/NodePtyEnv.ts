import * as os from "node:os";

import { PtyEnv } from "@trajs/env";
import { Cause, Data, Deferred, Effect, Layer, Queue, Sink, Stream } from "effect";
import { ChildProcessSpawner, type ChildProcess } from "effect/process";
import * as NodePty from "node-pty";

const buffered = 16;

// HACK: `ChildProcessSpawner.ExitStatus` has no constructor, so this builds its
// variants without writing `_tag` literals.
const Exit = Data.taggedEnum<PtyEnv.Exit>();

// SAFETY: the signal names the OS reports are the ones `ChildProcess.Signal` lists.
const signalNames: ReadonlyMap<number, ChildProcess.Signal> = new Map(
  Object.entries(os.constants.signals).map(([name, code]) => [code, name as ChildProcess.Signal]),
);

const exitStatus = ({ exitCode, signal }: { exitCode: number; signal?: number }): PtyEnv.Exit => {
  const name = signalNames.get(signal ?? 0);

  return name === undefined
    ? Exit.Exited({ code: ChildProcessSpawner.ExitCode(exitCode) })
    : Exit.Signaled({ signal: name });
};

export const layer: Layer.Layer<PtyEnv.PtyEnv> = Layer.succeed(PtyEnv.PtyEnv, {
  open: (command) =>
    Effect.gen(function* () {
      const program = command.program;

      const session = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            NodePty.spawn(program, [...(command.args ?? [])], {
              env: { ...process.env, ...command.environment },
              cwd: command.directory,
              cols: command.size?.columns,
              rows: command.size?.rows,
              encoding: null,
            }),
          catch: (cause) => PtyEnv.PtyError.failed(program, cause),
        }),
        (session) => Effect.sync(() => session.kill("SIGHUP")),
      );

      const chunks = yield* Queue.unbounded<Uint8Array, Cause.Done>();
      const exited = yield* Deferred.make<PtyEnv.Exit>();

      session.onData((data) => {
        Queue.offerUnsafe(chunks, Buffer.from(data));

        if (Queue.sizeUnsafe(chunks) >= buffered) session.pause();
      });

      session.onExit((event) => {
        Deferred.doneUnsafe(exited, Effect.succeed(exitStatus(event)));
        Queue.endUnsafe(chunks);
      });

      const send = (signal: ChildProcess.Signal) => Effect.sync(() => session.kill(signal));

      return {
        output: Stream.fromQueue(chunks).pipe(
          Stream.tap(() => Effect.sync(() => session.resume())),
        ),
        input: Sink.forEach((bytes: Uint8Array) =>
          Effect.sync(() => session.write(Buffer.from(bytes))),
        ),
        resize: (size) =>
          Effect.try({
            try: () => session.resize(size.columns, size.rows),
            catch: (cause) => PtyEnv.PtyError.failed(program, cause),
          }),
        exit: Deferred.await(exited),
        kill: (options) =>
          Effect.gen(function* () {
            yield* send(options?.killSignal ?? "SIGTERM");

            if (options?.forceKillAfter === undefined) return;

            yield* Deferred.await(exited).pipe(
              Effect.timeoutOrElse({
                duration: options.forceKillAfter,
                orElse: () => send("SIGKILL"),
              }),
            );
          }),
      };
    }),
});
