import { resolve } from "node:path/posix";

import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { type Input, input } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const measure = (source: Input, flags: string) =>
  source.pipe(
    Stream.runFold(
      () => ({
        size: 0,
        lines: 0,
        words: 0,
        space: true,
        decoder: flags.includes("w") ? new TextDecoder() : undefined,
      }),
      (counts, data) => {
        counts.size += data.length;

        if (flags.includes("l")) {
          for (let i = data.indexOf(10); i >= 0; i = data.indexOf(10, i + 1)) counts.lines++;
        }

        if (counts.decoder) {
          const text = counts.decoder.decode(data, { stream: true });

          for (const char of text) {
            const space = /\s/.test(char);

            if (!space && counts.space) counts.words++;

            counts.space = space;
          }
        }

        return counts;
      },
    ),
    Effect.map(({ size, lines, words, space, decoder }) => ({
      size,
      lines,
      words: words + Number(space && !!decoder?.decode()),
    })),
  );

export const wc = Command.make("wc", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const files = yield* Storage;
    const io = yield* Stdio.Stdio;
    const { flags, operands } = options(args);
    const show = flags || "lwc";

    if (/[^lwc]/.test(show)) return yield* diagnostic("wc", "invalid option");

    for (const name of operands.length ? operands : ["-"]) {
      const counts =
        name !== "-" && !show.includes("w")
          ? yield* files.metadata(resolve(directory, name))
          : yield* measure(input(io, files.fs, directory, name), show);

      const columns: Array<string> = [];

      if (show.includes("l")) columns.push(String(counts.lines));

      if (show.includes("w") && "words" in counts) columns.push(String(counts.words));

      if (show.includes("c")) columns.push(String(counts.size));

      if (operands.length) columns.push(name);

      yield* Command.write(columns.join(" ") + "\n");
    }

    return 0;
  }),
});
