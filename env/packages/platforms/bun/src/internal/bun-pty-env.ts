import { PtyEnv } from "@trajs/env";
import { Cause, Effect, Queue, Sink, Stream } from "effect";

import * as Process from "#/internal/process.ts";

const buffered = 256;

export const open: PtyEnv.PtyEnv["open"] = Effect.fnUntraced(function* ({
  program,
  args = [],
  directory,
  environment,
  size,
}) {
  const failed = (cause: unknown) => PtyEnv.PtyError.failed(program, cause);
  const unavailable = (cause: unknown) => PtyEnv.PtyError.unavailable(program, cause);

  if (!Bun.Terminal || process.platform === "win32") return yield* unavailable("No PTY support");

  const chunks = yield* Queue.bounded<Uint8Array, Cause.Done | PtyEnv.PtyError>(buffered);

  const { child, exit, cancel } = yield* Process.spawn(
    Effect.try({
      try: () =>
        Bun.spawn([program, ...args], {
          cwd: directory,
          env: { ...Bun.env, ...environment },
          terminal: {
            cols: size?.columns,
            rows: size?.rows,
            data: (terminal, data) => {
              if (!Queue.offerUnsafe(chunks, data)) {
                Queue.failCauseUnsafe(chunks, Cause.fail(failed("Terminal output buffer full")));
                terminal.close();
              }
            },
            exit: (_, code) => {
              if (code === 0) Queue.endUnsafe(chunks);
              else Queue.failCauseUnsafe(chunks, Cause.fail(failed("Terminal read failed")));
            },
          },
        }),
      catch: failed,
    }),
    failed,
  );

  const terminal = child.terminal;

  if (!terminal) return yield* unavailable("No terminal attached");

  return {
    output: Stream.fromQueue(chunks),
    input: Sink.forEach((bytes: Uint8Array) =>
      Effect.try({ try: () => terminal.write(bytes), catch: failed }),
    ),
    resize: (size: PtyEnv.Size) =>
      Effect.try({ try: () => terminal.resize(size.columns, size.rows), catch: failed }),
    exit,
    cancel,
  };
});
