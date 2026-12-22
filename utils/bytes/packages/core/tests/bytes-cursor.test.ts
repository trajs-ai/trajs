import { ByteSize, Effect, Exit, Option, Stream } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Bytes from "#/Bytes.ts";
import * as BytesCursor from "#/BytesCursor.ts";

const source = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);

const run = <A, E>(f: (cursor: BytesCursor.BytesCursor) => Effect.Effect<A, E>): Promise<A> =>
  Effect.runPromise(Effect.flatMap(BytesCursor.make(Bytes.makeFromBuffer(source)), f));

describe("BytesCursor", () => {
  it("advances on read and stops at the end", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        const first = new Uint8Array(3);
        const firstCount = yield* cursor.read(first);
        const firstPosition = yield* cursor.position;

        const rest = new Uint8Array(16);
        const restCount = yield* cursor.read(rest);

        const atEnd = new Uint8Array(4);
        const endCount = yield* cursor.read(atEnd);
        const endPosition = yield* cursor.position;

        return {
          first: { count: firstCount, bytes: Array.from(first), position: firstPosition },
          rest: { count: restCount, bytes: Array.from(rest.subarray(0, restCount)) },
          end: { count: endCount, position: endPosition },
        };
      }),
    );

    expect(result.first).toEqual({ count: 3, bytes: [1, 2, 3], position: ByteSize.bytes(3) });
    expect(result.rest).toEqual({ count: 5, bytes: [4, 5, 6, 7, 8] });
    expect(result.end).toEqual({ count: 0, position: ByteSize.bytes(8) });
  });

  it("advances on readAlloc and returns none at the end", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        const first = yield* cursor.readAlloc(3);
        const rest = yield* cursor.readAlloc(100);
        const atEnd = yield* cursor.readAlloc(1);
        const position = yield* cursor.position;

        return { first, rest, atEnd, position };
      }),
    );

    expect(Option.isSome(result.first) && Array.from(result.first.value)).toEqual([1, 2, 3]);
    expect(Option.isSome(result.rest) && Array.from(result.rest.value)).toEqual([4, 5, 6, 7, 8]);
    expect(Option.isNone(result.atEnd)).toBe(true);
    expect(result.position).toBe(ByteSize.bytes(8));
  });

  it("seeks absolutely and relatively", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        yield* cursor.seek(5);
        const absolute = yield* cursor.position;

        const buffer = new Uint8Array(1);
        yield* cursor.read(buffer);

        yield* cursor.seek(-2, "current");
        const rewound = yield* cursor.position;

        return { absolute, byte: buffer[0], rewound };
      }),
    );

    expect(result).toEqual({ absolute: ByteSize.bytes(5), byte: 6, rewound: ByteSize.bytes(4) });
  });

  it("fails a seek before the start without moving", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        yield* cursor.seek(2);

        const error = yield* Effect.flip(cursor.seek(-3, "current"));
        const position = yield* cursor.position;

        return { error, position };
      }),
    );

    expect(result.error).toBeInstanceOf(BytesCursor.BytesCursorError);
    expect(result.error.reason).toBe("beforeStart");
    expect(result.position).toBe(ByteSize.bytes(2));
  });

  it("allows seeking past the end", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        const position = yield* cursor.seek(100);
        const remaining = yield* cursor.remaining;
        const buffer = new Uint8Array(4);
        const count = yield* cursor.read(buffer);

        return { position, remaining, count };
      }),
    );

    expect(result).toEqual({ position: ByteSize.bytes(100), remaining: ByteSize.zero, count: 0 });
  });

  it("streams from the current position and advances", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        yield* cursor.seek(1);
        const chunks = yield* cursor.stream({ chunkSize: 3 }).pipe(Stream.runCollect);
        const position = yield* cursor.position;

        return { chunks: chunks.map((chunk) => Array.from(chunk)), position };
      }),
    );

    expect(result.chunks).toEqual([[2, 3, 4], [5, 6, 7], [8]]);
    expect(result.position).toBe(ByteSize.bytes(8));
  });

  it("honors bytesToRead while streaming", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        yield* cursor.seek(1);

        const chunks = yield* cursor
          .stream({ bytesToRead: 4, chunkSize: 2 })
          .pipe(Stream.runCollect);

        const position = yield* cursor.position;

        return { chunks: chunks.map((chunk) => Array.from(chunk)), position };
      }),
    );

    expect(result.chunks).toEqual([
      [2, 3],
      [4, 5],
    ]);
    expect(result.position).toBe(ByteSize.bytes(5));
  });

  it("leaves the position unchanged when the underlying read fails", async () => {
    const failing = Bytes.make<string>({
      length: Effect.succeed(ByteSize.bytes(8)),
      read: () => Effect.fail("boom"),
    });

    const result = await Effect.runPromise(
      Effect.flatMap(BytesCursor.make(failing), (cursor) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(cursor.read(new Uint8Array(1)));
          const position = yield* cursor.position;

          return { failed: Exit.isFailure(exit), position };
        }),
      ),
    );

    expect(result).toEqual({ failed: true, position: ByteSize.zero });
  });

  it("serializes concurrent reads", async () => {
    const result = await run((cursor) =>
      Effect.gen(function* () {
        const reads = Array.from({ length: source.length }, () => {
          const buffer = new Uint8Array(1);

          return Effect.map(cursor.read(buffer), (count) => ({ count, byte: buffer[0] }));
        });

        const results = yield* Effect.all(reads, { concurrency: "unbounded" });
        const position = yield* cursor.position;

        return { results, position };
      }),
    );

    expect(result.results.every((read) => read.count === 1)).toBe(true);
    expect(result.results.map((read) => read.byte).sort((a, b) => a - b)).toEqual(
      Array.from(source),
    );
    expect(result.position).toBe(ByteSize.bytes(source.length));
  });
});
