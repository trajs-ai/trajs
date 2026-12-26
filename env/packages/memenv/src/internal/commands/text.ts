import { resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, lines } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const records = (
  io: Stdio.Stdio,
  fs: FileSystemEnv.FileSystemEnv,
  directory: string,
  names: ReadonlyArray<string>,
) =>
  Stream.fromArray(names.length ? names : ["-"]).pipe(
    Stream.flatMap((name) => {
      const { path, stream } = input(io, directory, name);

      return lines((stream ?? fs.read(path)).pipe(Stream.map((data) => ({ data }))));
    }),
    Stream.map(({ data }) =>
      Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString().replace(/\n$/, ""),
    ),
  );

const ranges = (list: string) => {
  const result: Array<readonly [number, number]> = [];

  for (const part of list.split(",")) {
    if (!/^(?:\d+|\d+-\d*|-\d+)$/.test(part)) return;

    const [first, last] = part.split("-");
    const start = Number(first || 1);
    const end = last === undefined ? start : Number(last || Infinity);

    if (start < 1 || end < start) return;

    result.push([start, end]);
  }

  return result;
};

export const cut = Command.make("cut", {
  dependencies: [FileSystemEnv.FileSystemEnv],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const io = yield* Stdio.Stdio;
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const { flags, values, operands, missing } = options(args, "dfc");
    const delimiter = values.get("d") ?? "\t";
    const fields = values.has("f");
    const selected = ranges(values.get("f") ?? values.get("c") ?? "");

    if (
      missing ||
      !selected ||
      /[^dfcs]/.test(flags) ||
      fields === values.has("c") ||
      Buffer.byteLength(delimiter) !== 1 ||
      (!fields && /[sd]/.test(flags))
    )
      return yield* diagnostic("cut", "invalid fields or delimiter");

    yield* records(io, fs, directory, operands).pipe(
      Stream.map((line) => {
        if (fields && !line.includes(delimiter)) return flags.includes("s") ? "" : line + "\n";

        const parts = fields ? line.split(delimiter) : Array.from(line);

        return (
          parts
            .filter((_, i) => selected.some(([start, end]) => i + 1 >= start && i + 1 <= end))
            .join(fields ? delimiter : "") + "\n"
        );
      }),
      Command.write,
    );

    return 0;
  }),
});

export const sort = Command.make("sort", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const files = yield* Storage;
    const io = yield* Stdio.Stdio;
    const { flags, values, operands, missing } = options(args, "tko");
    const delimiter = values.get("t");
    const field = values.get("k");

    if (
      missing ||
      /[^tnkrsuo]/.test(flags) ||
      flags.indexOf("k") !== flags.lastIndexOf("k") ||
      (delimiter !== undefined && Buffer.byteLength(delimiter) !== 1) ||
      (field !== undefined && !/^([1-9]\d*),\1n?$/.test(field))
    )
      return yield* diagnostic("sort", "invalid option or key", 2);

    const index = field ? Number.parseInt(field, 10) - 1 : undefined;
    const numeric = flags.includes("n") || field?.endsWith("n");

    const sorted = yield* files.sort(records(io, files.fs, directory, operands), {
      key: (line) => {
        const value = index === undefined ? line : (line.split(delimiter ?? /[ \t]+/)[index] ?? "");

        return numeric ? Number(/^[ \t]*-?(?:\d+\.?\d*|\.\d+)/.exec(value)?.[0] ?? 0) : value;
      },
      reverse: flags.includes("r"),
      stable: flags.includes("s"),
      unique: flags.includes("u"),
    });

    const output = values.get("o");

    if (output === undefined) yield* Command.write(sorted);
    else {
      const path = resolve(directory, output);

      yield* files.fs.write(path, new Uint8Array());
      yield* sorted.pipe(
        Stream.chunks,
        Stream.runForEach((chunk) => files.append(path, Buffer.from(chunk.join("")))),
      );
    }

    return 0;
  }),
});

export const uniq = Command.make("uniq", {
  dependencies: [FileSystemEnv.FileSystemEnv],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const io = yield* Stdio.Stdio;
    const { flags, operands } = options(args);

    if (/[^cdiu]/.test(flags) || operands.length > 1)
      return yield* diagnostic("uniq", "invalid arguments");

    const group = (line: string, key: string, count: number) => ({ line, key, count });

    const print = ({ line, count }: ReturnType<typeof group>) => {
      if (!count || (flags.includes("d") && count === 1) || (flags.includes("u") && count > 1))
        return [];

      const prefix = flags.includes("c") ? String(count).padStart(7) + " " : "";

      return [prefix + line + "\n"];
    };

    yield* records(io, fs, directory, operands).pipe(
      Stream.mapAccum(
        () => group("", "", 0),
        (previous, line) => {
          const key = flags.includes("i") ? line.toLowerCase() : line;

          if (previous.count && previous.key === key) {
            previous.count++;

            return [previous, []];
          }

          return [group(line, key, 1), print(previous)];
        },
        { onHalt: print },
      ),
      Command.write,
    );

    return 0;
  }),
});

const charset = (value: string) => {
  const text = value
    .replaceAll("[:digit:]", "0-9")
    .replaceAll("[:blank:]", " \t")
    .replace(/\\([0-7]{1,3}|[nrt\\])/g, (_, code: string) => {
      if (code === "n") return "\n";

      if (code === "t") return "\t";

      if (code === "r") return "\r";

      if (code === "\\") return "\\";

      return String.fromCharCode(Number.parseInt(code, 8));
    });

  if (/\P{ASCII}|\[:/u.test(text)) return;

  const codes: Array<number> = [];

  for (let i = 0; i < text.length; i++) {
    const start = text.charCodeAt(i);

    if (text[i + 1] === "-" && i + 2 < text.length) {
      const end = text.charCodeAt(i + 2);

      if (end < start) return;

      for (let code = start; code <= end; code++) codes.push(code);
      i += 2;
    } else codes.push(start);
  }

  return codes;
};

export const tr = Command.make("tr", {
  run: Effect.fnUntraced(function* ({ args }) {
    const { flags, operands } = options(args);
    const remove = flags.includes("d");
    const squeeze = flags.includes("s");
    const source = charset(operands[0] ?? "");
    const target = charset(operands[1] ?? "");

    if (
      /[^ds]/.test(flags) ||
      !source ||
      !target ||
      !operands.length ||
      operands.length > 2 ||
      (remove ? operands.length !== (squeeze ? 2 : 1) : !target.length && !squeeze)
    )
      return yield* diagnostic("tr", "invalid sets");

    const table = Uint8Array.from({ length: 256 }, (_, i) => i);
    const deleted = new Set(remove ? source : []);
    const repeated = new Set(squeeze ? (target.length ? target : source) : []);

    if (!remove && target.length) {
      for (const [i, code] of source.entries())
        table[code] = target[Math.min(i, target.length - 1)];
    }

    const io = yield* Stdio.Stdio;

    yield* io.stdin.pipe(
      Stream.mapAccum(
        () => -1,
        (last, chunk) => {
          const output = new Uint8Array(chunk.length);
          let length = 0;

          for (const byte of chunk) {
            if (deleted.has(byte)) continue;

            const next = table[byte];

            if (last !== next || !repeated.has(next)) output[length++] = next;
            last = next;
          }

          return [last, [output.subarray(0, length)]];
        },
      ),
      Command.write,
    );

    return 0;
  }),
});
