import { Context, Effect, Stdio, Stream } from "effect";

interface Cursor {
  readonly stdin: Stdio.Stdio["stdin"];
  pending?: Uint8Array;
}

const Cursor = Context.Reference<Cursor | undefined>("@trajs/envirt/Stdin", {
  defaultValue: () => undefined,
});

export const prefix = <E>(
  input: Stream.Stream<Uint8Array, E>,
  count: number,
  bytes: boolean,
  skip = false,
) =>
  Effect.gen(function* () {
    if (!count) return skip ? input : Stream.empty;

    const cursor = yield* Cursor;

    const chunks = input.pipe(
      Stream.mapAccum(
        () => count,
        (remaining, chunk) => {
          if (!remaining) return [0, [{ chunk, done: true }]];

          let end = 0;

          if (bytes) {
            end = Math.min(remaining, chunk.length);
            remaining -= end;
          } else {
            while (remaining) {
              end = chunk.indexOf(10, end) + 1;

              if (!end) break;

              remaining--;
            }
          }

          if (remaining) return [remaining, skip ? [] : [{ chunk, done: false }]];

          if (!skip && cursor?.stdin === input && end < chunk.length)
            cursor.pending = chunk.subarray(end);

          return [0, [{ chunk: skip ? chunk.subarray(end) : chunk.subarray(0, end), done: true }]];
        },
      ),
    );

    return (skip ? chunks : chunks.pipe(Stream.takeUntil(({ done }) => done))).pipe(
      Stream.map(({ chunk }) => chunk),
    );
  }).pipe(Stream.unwrap);

export const readLine = Effect.gen(function* () {
  const { stdin } = yield* Stdio.Stdio;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  const text = yield* prefix(stdin, 1, false).pipe(
    Stream.runFold(
      () => "",
      (line, chunk) => line + decoder.decode(chunk, { stream: true }),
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
