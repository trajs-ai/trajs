import { Context, Effect, Stdio, Stream } from "effect";

interface Cursor {
  readonly stdin: Stdio.Stdio["stdin"];
  pending?: Uint8Array;
}

const Cursor = Context.Reference<Cursor | undefined>("@trajs/env-memenv/Stdin", {
  defaultValue: () => undefined,
});

const take = <E>(source: Stream.Stream<Uint8Array, E>, count: number, cursor?: Cursor) =>
  source.pipe(
    Stream.mapAccum(
      () => count,
      (remaining, data) => {
        let end = 0;

        while (remaining > 0) {
          const next = data.indexOf(10, end);

          if (next < 0) break;

          end = next + 1;
          remaining--;
        }

        if (remaining === 0 && cursor && end < data.length) cursor.pending = data.subarray(end);

        return [
          remaining,
          [{ done: remaining === 0, data: remaining ? data : data.subarray(0, end) }],
        ];
      },
    ),
    Stream.takeUntil(({ done }) => done),
    Stream.map(({ data }) => data),
  );

export const firstLines = <E>(source: Stream.Stream<Uint8Array, E>, count: number) =>
  Cursor.pipe(
    Effect.map((cursor) => take(source, count, cursor?.stdin === source ? cursor : undefined)),
    Stream.unwrap,
  );

export const readLine = Effect.gen(function* () {
  const { stdin } = yield* Stdio.Stdio;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  const text = yield* firstLines(stdin, 1).pipe(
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
