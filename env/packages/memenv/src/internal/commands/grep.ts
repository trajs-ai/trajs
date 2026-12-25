import type { FileSystemError } from "@trajs/env";
import { Bytes, Effect, MutableList, Option, RegExp as Regex, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { OutputFile } from "#/internal/bash/redirection.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, type Line, lines, walk } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const matcher = (pattern: string, flags: string) => {
  const insensitive = flags.includes("i");
  const fixed = flags.includes("F");
  const whole = flags.includes("x");
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const needle = fixed && !insensitive ? Buffer.from(pattern) : undefined;

  const source = fixed
    ? Regex.escape(pattern)
    : flags.includes("E")
      ? pattern
      : pattern.replace(/\\.|\[[^\]]*\]|[+?|(){}]/g, (token) => {
          if (token.startsWith("[")) return token;

          if (token.startsWith("\\")) return /[+?|(){}]/.test(token[1]) ? token[1] : token;

          return "\\" + token;
        });

  const regex = new RegExp(whole ? "^(?:" + source + ")$" : source, insensitive ? "iu" : "u");

  const test = (line: Uint8Array) => {
    const data = line.at(-1) === 10 ? line.subarray(0, -1) : line;

    if (!needle) return regex.test(decoder.decode(data));

    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);

    return whole ? buffer.equals(needle) : buffer.includes(needle);
  };

  return { test, needle, regex };
};

interface Row extends Line {
  readonly context?: boolean;
  readonly separator?: boolean;
}

const withContext = <E>(
  source: Stream.Stream<Line, E>,
  test: (data: Uint8Array) => boolean,
  before: number,
  after: number,
  limit: number,
) =>
  source.pipe(
    Stream.mapAccum(
      () => ({ pending: MutableList.make<Line>(), last: 0, end: 0, count: 0 }),
      (state, line) => {
        const rows: Array<Row> = [];

        if (state.count < limit && test(line.data)) {
          const preceding = MutableList.takeAll(state.pending);
          const gap = state.last > 0 && line.number - preceding.length > state.last + 1;

          for (const item of preceding) rows.push({ ...item, context: true });

          rows.push(line);

          if (gap) rows[0] = { ...rows[0], separator: true };

          state.end = line.number + after;
          state.last = line.number;
          state.count++;
        } else if (line.number <= state.end) {
          rows.push({ ...line, context: true });
          state.last = line.number;
        } else if (before) {
          MutableList.append(state.pending, line);

          if (state.pending.length > before) MutableList.take(state.pending);
        }

        return [
          state,
          rows.map((row) => ({ ...row, done: state.count >= limit && row.number >= state.end })),
        ];
      },
    ),
    Stream.takeUntil(({ done }) => done),
  );

const format = (rows: ReadonlyArray<Row>, label: string, numbered: boolean, only?: RegExp) => {
  const parts: Array<Uint8Array> = [];

  for (const { number, data, context, separator } of rows) {
    const delimiter = context ? "-" : ":";
    const prefix = (label ? label + delimiter : "") + (numbered ? number + delimiter : "");

    if (separator) parts.push(Buffer.from("--\n"));

    if (only) {
      const line = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        .toString()
        .replace(/\n$/, "");

      for (const [match] of line.matchAll(only)) {
        if (match) parts.push(Buffer.from(prefix + match + "\n"));
      }
    } else {
      if (prefix) parts.push(Buffer.from(prefix));
      parts.push(data);

      if (data.at(-1) !== 10) parts.push(Buffer.from("\n"));
    }
  }

  return parts.length === 1 ? parts[0] : Bytes.concat(parts);
};

export const grep = Command.make("grep", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const storage = yield* Storage;
    const io = yield* Stdio.Stdio;
    const output = yield* OutputFile;
    const { flags, values, operands, missing } = options(args, "mABC");
    const [pattern, ...paths] = operands;

    if (
      missing ||
      pattern === undefined ||
      /[^FEincvrRxolqmABC]/.test(flags) ||
      (flags.includes("F") && flags.includes("E")) ||
      Array.from(values.values()).some((value) => !/^\d+$/.test(value))
    )
      return yield* diagnostic("grep", "invalid arguments", 2);

    const compiled = yield* Effect.try(() => matcher(pattern, flags)).pipe(Effect.option);

    if (Option.isNone(compiled)) return yield* diagnostic("grep", "invalid regular expression", 2);

    const { test, needle, regex } = compiled.value;
    const invert = flags.includes("v");
    const quiet = flags.includes("q");
    const list = flags.includes("l");
    const count = flags.includes("c");
    const numbered = flags.includes("n");
    const recursive = /[rR]/.test(flags);
    const only = flags.includes("o") ? new RegExp(regex.source, regex.flags + "g") : undefined;
    const limit = Number(values.get("m") ?? Infinity);
    const after = Number(values.get("A") ?? values.get("C") ?? 0);
    const before = Number(values.get("B") ?? values.get("C") ?? 0);
    const context = !quiet && !list && !count && !only && (before > 0 || after > 0);
    const selected = (data: Uint8Array) => test(data) !== invert;
    let status = 1;
    let done = false;

    const report = (error: FileSystemError) => {
      status = 2;

      return diagnostic("grep", error.message, 2).pipe(Effect.asVoid);
    };

    const searchFile = Effect.fnUntraced(function* (file: string, showName: boolean) {
      const name = file === "-" ? "(standard input)" : file;
      const label = showName ? name : "";
      const { path, stream } = input(io, directory, file);

      if (!stream && output === path && !quiet && !list && !count) {
        status = 2;
        yield* diagnostic("grep", file + ": input file is also the output", 2);

        return;
      }

      const source = stream
        ? stream.pipe(Stream.map((data) => ({ data })))
        : storage.scan(path, invert || context ? undefined : needle);

      const rows = lines(source);

      const matches = rows.pipe(
        Stream.filter(({ data }) => selected(data)),
        Stream.take(quiet || list ? Math.min(1, limit) : limit),
      );

      if (quiet || list || count) {
        const found = yield* matches.pipe(Stream.runCount);

        if (found && (quiet || status === 1)) status = 0;

        if (quiet) done = found > 0;
        else if (list) {
          if (found) yield* Command.write(name + "\n");
        } else yield* Command.write((label ? label + ":" : "") + found + "\n");

        return;
      }

      const outputRows = context ? withContext(rows, selected, before, after, limit) : matches;

      yield* outputRows.pipe(
        Stream.chunks,
        Stream.map((chunk) => {
          if (status === 1) status = 0;

          return only && invert ? new Uint8Array() : format(chunk, label, numbered, only);
        }),
        Command.write,
      );
    });

    for (const root of paths.length ? paths : [recursive ? "." : "-"]) {
      const inputs =
        recursive && !input(io, directory, root).stream
          ? walk(storage, directory, root, "file")
          : Stream.make(root);

      yield* inputs.pipe(
        Stream.mapEffect((path) =>
          searchFile(path, paths.length > 1 || path !== root).pipe(
            Effect.catchTag("FileSystemError", report),
          ),
        ),
        Stream.takeUntil(() => done),
        Stream.runDrain,
        Effect.catchTag("FileSystemError", report),
      );

      if (done) break;
    }

    return status;
  }),
});
