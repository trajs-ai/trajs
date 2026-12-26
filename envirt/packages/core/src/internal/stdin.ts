import { Context, Effect, Stdio, Stream } from "effect";

interface Cursor {
  readonly stdin: Stdio.Stdio["stdin"];
  pending?: Uint8Array;
}

const Cursor = Context.Reference<Cursor | undefined>("@trajs/envirt/Stdin", {
  defaultValue: () => undefined,
});

export const readLine = Effect.gen(function* () {
  const { stdin } = yield* Stdio.Stdio;
  const cursor = yield* Cursor;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  const text = yield* stdin.pipe(
    Stream.takeUntil((chunk) => chunk.includes(10)),
    Stream.runFold(
      () => "",
      (line, chunk) => {
        const end = chunk.indexOf(10) + 1;

        if (!end) return line + decoder.decode(chunk, { stream: true });

        if (cursor && end < chunk.length) cursor.pending = chunk.subarray(end);

        return line + decoder.decode(chunk.subarray(0, end), { stream: true });
      },
    ),
  );

  return text + decoder.decode() || undefined;
});

export const withInput = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const io = yield* Stdio.Stdio;

    if ((yield* Cursor)?.stdin === io.stdin) return yield* run;

    const next = yield* io.stdin.pipe(Stream.rechunk(1), Stream.toPull);
    const pull = next.pipe(Effect.map(([chunk]) => chunk));

    const cursor: Cursor = {
      stdin: Stream.fromEffectRepeat(
        Effect.suspend(() => {
          if (!cursor.pending) return pull;

          const chunk = cursor.pending;

          cursor.pending = undefined;

          return Effect.succeed(chunk);
        }),
      ),
    };

    return yield* run.pipe(
      Effect.provideService(Cursor, cursor),
      Effect.provideService(Stdio.Stdio, { ...io, stdin: cursor.stdin }),
    );
  }).pipe(Effect.scoped);
