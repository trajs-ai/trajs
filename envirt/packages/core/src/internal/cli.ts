import type { FileSystemError } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type * as Command from "#/Command.ts";

export const write: typeof Command.write = (data, options) =>
  Stdio.Stdio.use((io) => {
    const output = io[options?.stream ?? "stdout"]({ endOnDone: false });

    return (Stream.isStream(data) ? data : Stream.make(data)).pipe(Stream.run(output));
  });

export const diagnostic = (name: string, message: string, code = 1) =>
  write(`${name}: ${message}\n`, { stream: "stderr" }).pipe(Effect.as(code));

export const forEachPath = Effect.fnUntraced(function* <R>(
  name: string,
  paths: ReadonlyArray<string>,
  run: (path: string) => Effect.Effect<void, FileSystemError | PlatformError, R>,
) {
  let status = 0;

  for (const path of paths) {
    yield* run(path).pipe(
      Effect.catchTag("FileSystemError", (error) => {
        status = 1;

        return diagnostic(name, error.message);
      }),
    );
  }

  return status;
});
