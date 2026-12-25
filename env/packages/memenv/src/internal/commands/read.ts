import { FileSystemEnv } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import { input, lines } from "#/internal/commands/input.ts";
import { firstLines } from "#/internal/stdin.ts";
import { Storage } from "#/internal/storage.ts";

export const cat = Command.make("cat", {
  dependencies: [FileSystemEnv.FileSystem],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const io = yield* Stdio.Stdio;
    const fs = yield* FileSystemEnv.FileSystem;

    for (const file of args.length ? args : ["-"]) {
      const { path, stream } = input(io, directory, file);

      yield* (stream ?? fs.read(path)).pipe(Command.write);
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
        const { path, stream } = input(io, directory, file);

        if (count === 0) {
          if (!stream) yield* files.metadata(path);

          continue;
        }

        if (name === "head") {
          yield* firstLines(stream ?? files.fs.read(path), count).pipe(Command.write);
        } else if (stream) {
          yield* lines(stream.pipe(Stream.map((data) => ({ data })))).pipe(
            Stream.takeRight(count),
            Stream.map(({ data }) => data),
            Command.write,
          );
        } else {
          yield* files.tail(path, count).pipe(Command.write);
        }
      }

      return 0;
    }),
  });

export const head = takeLines("head");
export const tail = takeLines("tail");
