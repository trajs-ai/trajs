import { ExitStatus } from "@trajs/env";
import { Effect, Predicate } from "effect";

const exitStatus = (child: Bun.Subprocess, code: number): ExitStatus => {
  const signal = child.signalCode;

  if (signal === null) {
    const { Exited } = ExitStatus.cases;

    return Exited.make({ code: Exited.fields.code.make(code) });
  }

  return Predicate.isNumber(signal)
    ? ExitStatus.cases.Unknown.make({ status: String(signal) })
    : ExitStatus.cases.Signaled.make({ signal });
};

export const spawn = Effect.fnUntraced(function* <A extends Bun.Subprocess, E>(
  acquire: Effect.Effect<A, E>,
  failed: (cause: unknown) => E,
) {
  const child = yield* Effect.acquireRelease(acquire, (child) =>
    Effect.promise(async () => {
      try {
        if (!child.killed) child.kill("SIGKILL");
        await child.exited;
      } finally {
        child.terminal?.close();
      }
    }),
  );

  const cancel = yield* Effect.try({
    try: () => {
      if (!child.killed) child.kill("SIGTERM");
    },
    catch: failed,
  }).pipe(Effect.cached);

  const exit = Effect.tryPromise({
    try: () => child.exited,
    catch: failed,
  }).pipe(Effect.map((code) => exitStatus(child, code)));

  return { child, exit, cancel };
});
