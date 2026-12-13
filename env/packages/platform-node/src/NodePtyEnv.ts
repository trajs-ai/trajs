import * as os from "node:os";

import { PtyEnv } from "@trajs/env";
import { Cause, Data, Deferred, Effect, Layer, Queue, Sink, Stream } from "effect";
import { ChildProcessSpawner, type ChildProcess } from "effect/process";
import * as NodePty from "node-pty";

// A session holds this many chunks before it waits for a reader, so a program
// that prints faster than a reader reads waits in the terminal.
const buffered = 16;

// HACK: `ChildProcessSpawner.ExitStatus` has no constructor, so this builds its
// variants without writing `_tag` literals.
const Exit = Data.taggedEnum<PtyEnv.Exit>();

// node-pty reports the signal that ended a session by number, and the
// environment reports the name.
// SAFETY: the names the operating system reports are the ones the environment's
// signal type lists.
const signalNames: ReadonlyMap<number, ChildProcess.Signal> = new Map(
  Object.entries(os.constants.signals).map(([name, code]) => [code, name as ChildProcess.Signal]),
);

const exitStatus = ({ exitCode, signal }: { exitCode: number; signal?: number }): PtyEnv.Exit => {
  const name = signalNames.get(signal ?? 0);

  return name === undefined
    ? Exit.Exited({ code: ChildProcessSpawner.ExitCode(exitCode) })
    : Exit.Signaled({ signal: name });
};

export const layer: Layer.Layer<PtyEnv.Pty> = Layer.succeed(PtyEnv.Pty, {
  open: (command) =>
    Effect.gen(function* () {
      const program = command.program;

      const session = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            NodePty.spawn(program, [...(command.args ?? [])], {
              // A session extends the host's environment, and a terminal names
              // itself in `TERM`.
              env: { ...process.env, ...command.environment },
              cwd: command.directory,
              cols: command.size?.columns,
              rows: command.size?.rows,
              // Bytes pass through as they were written, so a program that
              // draws a screen is not mangled by a text decoder.
              encoding: null,
            }),
          catch: (cause) => PtyEnv.PtyError.failed(program, cause),
        }),
        // A session ends with the scope that opened it, as if its terminal closed.
        (session) => Effect.sync(() => session.kill("SIGHUP")),
      );

      const chunks = yield* Queue.unbounded<Uint8Array, Cause.Done>();
      const exited = yield* Deferred.make<PtyEnv.Exit>();

      session.onData((data) => {
        // The session opened with `encoding: null`, so the chunk holds the bytes
        // the program wrote under a text type.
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

            // A session that ignores the signal gets one it cannot, and a
            // session that exits first keeps the signal it was sent.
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
