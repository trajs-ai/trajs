import { Effect, Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

export const write = <E = never, R = never>(
  data: string | Uint8Array | Stream.Stream<string | Uint8Array, E, R>,
  options?: {
    readonly stream?: "stdout" | "stderr" | undefined;
  },
): Effect.Effect<void, PlatformError | E, Stdio.Stdio | R> =>
  Stdio.Stdio.use((io) => {
    const output = io[options?.stream ?? "stdout"]({ endOnDone: false });

    return (Stream.isStream(data) ? data : Stream.make(data)).pipe(Stream.run(output));
  });

export const diagnostic = (name: string, message: string, code = 1) =>
  write(`${name}: ${message}\n`, { stream: "stderr" }).pipe(Effect.as(code));
