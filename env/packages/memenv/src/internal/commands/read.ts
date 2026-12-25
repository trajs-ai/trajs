import { resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import { type Input, input, lines } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const firstLines = (source: Input, count: number) =>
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

        return [
          remaining,
          [{ done: remaining === 0, data: remaining ? data : data.subarray(0, end) }],
        ];
      },
    ),
    Stream.takeUntil(({ done }) => done),
    Stream.map(({ data }) => data),
  );

export const cat = Command.make("cat", {
  dependencies: [FileSystemEnv.FileSystem],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const io = yield* Stdio.Stdio;
    const fs = yield* FileSystemEnv.FileSystem;

    for (const file of args.length ? args : ["-"]) {
      yield* input(io, fs, directory, file).pipe(Command.write);
    }

    return 0;
  }),
});

const takeLines = (name: "head" | "tail") =>
  Command.make(name, {
    dependencies: [Storage],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      const io = yield* Stdio.Stdio;
      const files = yield* Storage;
      const limit = args[0] === "-n";
      const count = limit ? Number(args[1]) : 10;
      const operands = limit ? args.slice(2) : args;

      if (!Number.isSafeInteger(count) || count < 0) {
        return yield* diagnostic(name, "invalid line count");
      }

      for (const file of operands.length ? operands : ["-"]) {
        if (count === 0) {
          if (file !== "-") yield* files.metadata(resolve(directory, file));

          continue;
        }

        if (name === "head") {
          const source = input(io, files.fs, directory, file);

          yield* firstLines(source, count).pipe(Command.write);
        } else if (file === "-") {
          yield* lines(io.stdin.pipe(Stream.map((data) => ({ data })))).pipe(
            Stream.takeRight(count),
            Stream.map(({ data }) => data),
            Command.write,
          );
        } else {
          yield* files.tail(resolve(directory, file), count).pipe(Command.write);
        }
      }

      return 0;
    }),
  });

export const head = takeLines("head");
export const tail = takeLines("tail");
