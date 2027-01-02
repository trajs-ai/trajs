import * as os from "node:os";

import { ExitStatus, PtyEnv } from "@trajs/env";
import { forceKillAfter } from "@trajs/env/remote/RemoteChildProcessSpawner";
import { Cause, Deferred, type Duration, Effect, Layer, Queue, Sink, Stream } from "effect";
import { ChildProcessSpawner, type ChildProcess } from "effect/process";
import * as NodePty from "node-pty";

const buffered = 16;

// SAFETY: the signal names the OS reports are the ones `ChildProcess.Signal` lists.
const signalNames: ReadonlyMap<number, ChildProcess.Signal> = new Map(
  Object.entries(os.constants.signals).map(([name, code]) => [code, name as ChildProcess.Signal]),
);

const exitStatus = ({ exitCode, signal }: { exitCode: number; signal?: number }): ExitStatus => {
  if (!signal)
    return ExitStatus.cases.Exited.make({ code: ChildProcessSpawner.ExitCode(exitCode) });

  const name = signalNames.get(signal);

  return name === undefined
    ? ExitStatus.cases.Unknown.make({ status: String(signal) })
    : ExitStatus.cases.Signaled.make({ signal: name });
};

const close = Effect.fnUntraced(function* (
  session: NodePty.IPty,
  exited: Deferred.Deferred<ExitStatus>,
  grace: Duration.Duration,
) {
  if (Deferred.isDoneUnsafe(exited)) return;

  session.kill();
  const exit = Deferred.await(exited);

  if (process.platform === "win32") return yield* exit;

  const forceKill = Effect.gen(function* () {
    yield* Effect.sleep(grace);

    if (!Deferred.isDoneUnsafe(exited)) session.kill("SIGKILL");

    return yield* exit;
  });

  return yield* exit.pipe(Effect.raceFirst(forceKill));
});

const make = (grace: Duration.Duration) =>
  PtyEnv.PtyEnv.of({
    open: (command) =>
      Effect.gen(function* () {
        const program = command.program;
        const chunks = yield* Queue.unbounded<Uint8Array, Cause.Done>();
        const exited = yield* Deferred.make<ExitStatus>();

        const session = yield* Effect.acquireRelease(
          Effect.try({
            try: () => {
              const session = NodePty.spawn(program, [...(command.args ?? [])], {
                env: { ...process.env, ...command.environment },
                cwd: command.directory,
                cols: command.size?.columns,
                rows: command.size?.rows,
                encoding: null,
              });

              session.onExit((event) => {
                Deferred.doneUnsafe(exited, Effect.succeed(exitStatus(event)));
                Queue.endUnsafe(chunks);
              });

              return session;
            },
            catch: (cause) => PtyEnv.PtyError.failed(program, cause),
          }),
          (session) => close(session, exited, grace),
        );

        session.onData((data) => {
          Queue.offerUnsafe(chunks, Buffer.from(data));

          if (Queue.sizeUnsafe(chunks) >= buffered) session.pause();
        });

        const cancel = yield* Effect.try({
          try: () => {
            if (!Deferred.isDoneUnsafe(exited))
              session.kill(process.platform === "win32" ? undefined : "SIGTERM");
          },
          catch: (cause) => PtyEnv.PtyError.failed(program, cause),
        }).pipe(Effect.cached);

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
          cancel,
        };
      }),
  });

export const layer: Layer.Layer<PtyEnv.PtyEnv> = Layer.effect(
  PtyEnv.PtyEnv,
  forceKillAfter.pipe(Effect.map(make)),
);
