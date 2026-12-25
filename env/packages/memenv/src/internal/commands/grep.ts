import type { FileSystemError } from "@trajs/env";
import { Bytes, Effect, Option, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, type Line, lines, walk } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const matcher = (pattern: string, flags: string) => {
  const insensitive = flags.includes("i");
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  if (flags.includes("F")) {
    if (insensitive) {
      const search = pattern.toLowerCase();

      return { test: (line: Uint8Array) => decoder.decode(line).toLowerCase().includes(search) };
    }

    const needle = Buffer.from(pattern);

    return {
      needle,
      test: (line: Uint8Array) =>
        Buffer.from(line.buffer, line.byteOffset, line.byteLength).includes(needle),
    };
  }

  const regex = new RegExp(pattern, insensitive ? "i" : "");

  return { test: (line: Uint8Array) => regex.test(decoder.decode(line)) };
};

const formatMatches = (matches: ReadonlyArray<Line>, prefix: string, numbered: boolean) => {
  const parts: Array<Uint8Array> = [];

  for (const { number, data } of matches) {
    if (prefix || numbered) parts.push(Buffer.from(prefix + (numbered ? number + ":" : "")));

    parts.push(data);

    if (data.at(-1) !== 10) parts.push(Buffer.from("\n"));
  }

  return parts.length === 1 ? parts[0] : Bytes.concat(parts);
};

export const grep = Command.make("grep", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const storage = yield* Storage;
    const io = yield* Stdio.Stdio;
    const { flags, operands } = options(args);
    const [pattern, ...paths] = operands;

    if (pattern === undefined || /[^FEincvrR]/.test(flags))
      return yield* diagnostic("grep", "invalid arguments", 2);

    const compiled = yield* Effect.try(() => matcher(pattern, flags)).pipe(Effect.option);

    if (Option.isNone(compiled)) return yield* diagnostic("grep", "invalid regular expression", 2);

    const { test, needle } = compiled.value;
    const invert = flags.includes("v");
    const count = flags.includes("c");
    const numbered = flags.includes("n");

    const recursive = /[rR]/.test(flags);
    let status = 1;

    const report = (error: FileSystemError) => {
      status = 2;

      return diagnostic("grep", error.message, 2).pipe(Effect.asVoid);
    };

    const searchFile = Effect.fnUntraced(function* (file: string, showName: boolean) {
      const prefix = showName ? file + ":" : "";
      const { path, stream } = input(io, directory, file);

      // TODO: Benchmark when grep -F should skip SQLite instr and scan bytes directly.
      const source = stream
        ? stream.pipe(Stream.map((data) => ({ data })))
        : storage.scan(path, invert ? undefined : needle);

      const matches = lines(source).pipe(
        Stream.filter(
          ({ data }) => test(data.at(-1) === 10 ? data.subarray(0, -1) : data) !== invert,
        ),
      );

      const search = count
        ? matches.pipe(Stream.runCount)
        : matches.pipe(
            Stream.chunks,
            Stream.runFoldEffect(
              () => 0,
              (found, chunk) => {
                const data = formatMatches(chunk, prefix, numbered);

                return Command.write(data).pipe(Effect.as(found + chunk.length));
              },
            ),
          );

      const found = yield* search;

      if (found && status === 1) status = 0;

      if (count) yield* Command.write(prefix + found + "\n");
    });

    for (const root of paths.length ? paths : [recursive ? "." : "-"]) {
      const inputs =
        recursive && !input(io, directory, root).stream
          ? walk(storage, directory, root, "file")
          : Stream.make(root);

      yield* inputs.pipe(
        Stream.runForEach((path) =>
          searchFile(path, paths.length > 1 || path !== root).pipe(
            Effect.catchTag("FileSystemError", report),
          ),
        ),
        Effect.catchTag("FileSystemError", report),
      );
    }

    return status;
  }),
});
