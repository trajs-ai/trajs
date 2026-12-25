import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { type Input, input } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const empty = () => ({ size: 0, lines: 0, words: 0, chars: 0 });

const measure = (source: Input, flags: string) => {
  const decoder = /[wm]/.test(flags) ? new TextDecoder("utf-8", { ignoreBOM: true }) : undefined;
  let space = true;

  return source.pipe(
    Stream.runFold(empty, (counts, data) => {
      counts.size += data.length;

      if (flags.includes("l")) {
        for (let i = data.indexOf(10); i >= 0; i = data.indexOf(10, i + 1)) counts.lines++;
      }

      if (decoder) {
        for (const char of decoder.decode(data, { stream: true })) {
          counts.chars++;

          if (!flags.includes("w")) continue;

          const next = /\s/.test(char);

          if (!next && space) counts.words++;

          space = next;
        }
      }

      return counts;
    }),
  );
};

export const wc = Command.make("wc", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const files = yield* Storage;
    const io = yield* Stdio.Stdio;
    const { flags, operands } = options(args);
    const show = flags || "lwc";
    const total = empty();

    if (/[^lwmc]/.test(show)) return yield* diagnostic("wc", "invalid option");

    const print = (counts: ReturnType<typeof empty>, name?: string) => {
      const columns: Array<string> = [];

      if (show.includes("l")) columns.push(String(counts.lines));

      if (show.includes("w")) columns.push(String(counts.words));

      if (show.includes("m")) columns.push(String(counts.chars));

      if (show.includes("c")) columns.push(String(counts.size));

      if (columns.length > 1 && (!name || name === "-")) {
        for (let i = 0; i < columns.length; i++) columns[i] = columns[i].padStart(7);
      }

      if (name !== undefined) columns.push(name);

      return Command.write(columns.join(" ") + "\n");
    };

    let status = 0;

    for (const name of operands.length ? operands : ["-"]) {
      const { path, stream } = input(io, directory, name);

      const read =
        !stream && !/[wm]/.test(show)
          ? files.metadata(path).pipe(Effect.map((meta) => ({ ...empty(), ...meta })))
          : measure(stream ?? files.fs.read(path), show);

      const counts = yield* read.pipe(
        Effect.catchTag("FileSystemError", (error) =>
          diagnostic("wc", error.message).pipe(Effect.as(undefined)),
        ),
      );

      if (!counts) {
        status = 1;
        continue;
      }

      total.lines += counts.lines;
      total.words += counts.words;
      total.chars += counts.chars;
      total.size += counts.size;
      yield* print(counts, operands.length ? name : undefined);
    }

    if (operands.length > 1) yield* print(total, "total");

    return status;
  }),
});
