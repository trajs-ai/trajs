import { type ProcessEnv, ProcessError } from "@trajs/env";
import { Effect, Predicate, Scope, Semaphore, Stream } from "effect";

import type * as Bash from "#/Bash.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import type * as Interpreter from "#/internal/bash/interpreter.ts";
import { make as makeShell } from "#/internal/bash/shell.ts";
import type * as Process from "#/internal/process.ts";

const closed = () => ProcessError.unavailable("bash", "Bash session closed");

const result = Effect.fnUntraced(function* (handle: ProcessEnv.ProcessHandle) {
  const [stdout, stderr, exit] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.mkUint8Array),
      handle.stderr.pipe(Stream.mkUint8Array),
      handle.exit,
      Stream.run(Stream.empty, handle.stdin),
    ],
    { concurrency: "unbounded" },
  );

  return { stdout, stderr, exit };
});

export const make = (
  scope: Scope.Scope,
  start: ReturnType<typeof Process.make>["start"],
  evaluate: ReturnType<typeof Interpreter.make>,
): Bash.Sessions["Service"] => ({
  open: Effect.fnUntraced(function* (options) {
    const owner = yield* Effect.acquireRelease(Scope.fork(scope), Scope.close);

    if (Predicate.isTagged(owner.state, "Closed"))
      return yield* EnvirtError.processFailed(closed());

    const shell = makeShell(options);
    const lock = yield* Semaphore.make(1);

    const isClosed = Effect.sync(() => shell.exited || Predicate.isTagged(owner.state, "Closed"));

    const available = isClosed.pipe(
      Effect.flatMap((done) => (done ? Effect.fail(closed()) : Effect.void)),
    );

    // An earlier script can exit the shell while this one waits.
    const ready = Semaphore.takeScoped(lock, 1).pipe(Effect.andThen(available));

    const spawn = Effect.fnUntraced(function* (script: string) {
      yield* available;

      return yield* start(owner, "bash", [], evaluate(shell, script), ready);
    });

    return {
      isClosed,
      spawn: (script) => spawn(script).pipe(Effect.mapError(EnvirtError.processFailed)),
      run: (script) =>
        spawn(script).pipe(
          Effect.flatMap(result),
          Effect.mapError(EnvirtError.processFailed),
          Effect.scoped,
        ),
    };
  }),
});
