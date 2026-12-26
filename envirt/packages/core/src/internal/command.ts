import { resolve } from "node:path/posix";

import { FileSystemEnv, type FileSystemError } from "@trajs/env";
import { Effect, MutableList, Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type * as Command from "#/Command.ts";
import { diagnostic, write } from "#/internal/cli.ts";
import { prefix } from "#/internal/stdin.ts";

type Input = Stream.Stream<Uint8Array, FileSystemError | PlatformError>;

const suffix = (input: Input, count: number, bytes: boolean, exclude: boolean) =>
  input.pipe(
    Stream.mapAccum(
      () => ({ chunks: MutableList.make<Uint8Array>(), size: 0, partial: false }),
      (state, chunk) => {
        const output: Array<Uint8Array> = [];

        if (!chunk.length) return [state, output];

        MutableList.append(state.chunks, chunk);

        if (bytes) state.size += chunk.length;
        else {
          // A line spanning chunks counts once, even without a final newline.
          if (state.partial) state.size--;

          for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1)) state.size++;

          state.partial = chunk.at(-1) !== 10;

          if (state.partial) state.size++;
        }

        while (state.size > count) {
          const first = MutableList.take(state.chunks);

          if (first === MutableList.Empty) break;

          let end = 0;

          if (bytes) {
            end = Math.min(state.size - count, first.length);
            state.size -= end;
          } else {
            while (state.size > count) {
              const newline = first.indexOf(10, end);

              if (newline < 0) {
                end = first.length;
                break;
              }

              end = newline + 1;
              state.size--;
            }
          }

          if (exclude) output.push(first.subarray(0, end));

          if (end < first.length) MutableList.prepend(state.chunks, first.subarray(end));
        }

        return [state, output];
      },
      { onHalt: ({ chunks }) => (exclude ? [] : MutableList.takeAll(chunks)) },
    ),
  );

export const slice = (name: "head" | "tail"): Command.Run<FileSystemEnv.FileSystemEnv> =>
  Effect.fnUntraced(function* ({ args, directory }) {
    let bytes = false;
    let value = "10";
    let verbose: boolean | undefined;
    let i = 0;

    for (; i < args.length; i++) {
      const arg = args[i];

      if (arg === "--") {
        i++;
        break;
      }

      if (arg === "-" || !arg.startsWith("-")) break;

      if (arg === "-q" || arg === "-v") verbose = arg === "-v";
      else if (/^-\d+$/.test(arg)) {
        bytes = false;
        value = arg.slice(1);
      } else {
        const option = /^-(n|c)(.*)$|^--(lines|bytes)(?:=(.*))?$/.exec(arg);

        if (!option) return yield* diagnostic(name, "invalid option: " + arg);

        bytes = option[1] === "c" || option[3] === "bytes";
        value = option[1] ? option[2] || args[++i] : (option[4] ?? args[++i]);

        if (value === undefined) return yield* diagnostic(name, "missing count for " + arg);
      }
    }

    const count = Math.abs(Number(value));

    if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(count))
      return yield* diagnostic(name, "invalid count: " + value);

    const paths = i < args.length ? args.slice(i) : ["-"];
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const { stdin } = yield* Stdio.Stdio;
    const headers = verbose ?? paths.length > 1;
    const fromStart = name === "tail" && value.startsWith("+");
    const exclude = name === "head" && value.startsWith("-");
    let status = 0;
    let separator = "";

    const select = (input: Input) => {
      if (fromStart) return prefix(input, Math.max(0, count - 1), bytes, true);

      if (!count) return exclude ? input : Stream.empty;

      if (name === "head" && !exclude) return prefix(input, count, bytes);

      return suffix(input, count, bytes, exclude);
    };

    for (const path of paths) {
      status = yield* Effect.gen(function* () {
        const file = resolve(directory, path);

        if (path !== "-" && (headers || !count)) yield* fs.stat(file);

        if (headers) {
          yield* write(separator + "==> " + (path === "-" ? "standard input" : path) + " <==\n");
          separator = "\n";
        }

        yield* write(select(path === "-" ? stdin : fs.read(file)));

        return status;
      }).pipe(Effect.catchTag("FileSystemError", (error) => diagnostic(name, error.message)));
    }

    return status;
  });

export const wc: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
}) {
  const fs = yield* FileSystemEnv.FileSystemEnv;
  const { stdin } = yield* Stdio.Stdio;
  let flags = "";
  let i = 0;

  for (; i < args.length; i++) {
    const arg = args[i];

    if (arg === "--") {
      i++;
      break;
    }

    if (arg === "-" || !arg.startsWith("-")) break;

    if (!/^-[lwc]+$/.test(arg)) return yield* diagnostic("wc", "invalid option: " + arg);

    flags += arg.slice(1);
  }

  const paths = i < args.length ? args.slice(i) : ["-"];
  const total = { l: 0, w: 0, c: 0 };
  const fields = (["l", "w", "c"] as const).filter((key) => !flags || flags.includes(key));

  const print = (counts: typeof total, path?: string) =>
    write(
      fields.map((key) => counts[key]).join(" ") + (path === undefined ? "" : " " + path) + "\n",
    );

  let status = 0;

  for (const path of paths) {
    const input: Input = path === "-" ? stdin : fs.read(resolve(directory, path));

    const result = yield* input.pipe(
      Stream.runFold(
        () => ({ l: 0, w: 0, c: 0, word: false }),
        (state, chunk) => {
          state.c += chunk.length;

          if (!flags || flags.includes("w")) {
            for (const byte of chunk) {
              if (byte === 10) state.l++;

              const word = byte !== 32 && (byte < 9 || byte > 13);

              if (word && !state.word) state.w++;
              state.word = word;
            }
          } else if (flags.includes("l")) {
            for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1)) state.l++;
          }

          return state;
        },
      ),
      Effect.catchTag("FileSystemError", (error) =>
        diagnostic("wc", error.message).pipe(Effect.asVoid),
      ),
    );

    if (!result) {
      status = 1;
      continue;
    }

    for (const key of fields) total[key] += result[key];

    yield* print(result, args[i] === undefined ? undefined : path);
  }

  if (paths.length > 1) yield* print(total, "total");

  return status;
});

const options = {
  cut: "bcdfFO",
  sort: "ktoST",
  uniq: "fsw",
};

const values = new Set([
  "--bytes",
  "--characters",
  "--delimiter",
  "--fields",
  "--output-delimiter",
  "--sort",
  "--key",
  "--field-separator",
  "--parallel",
  "--buffer-size",
  "--compress-program",
  "--batch-size",
  "--check-chars",
  "--skip-chars",
  "--skip-fields",
]);

// The upstream multicall binary starts in /, regardless of PWD.
export const operands = (
  name: keyof typeof options,
  invocation: Command.Invocation,
): Command.Invocation => {
  const { directory } = invocation;

  if (directory === "/") return invocation;

  const args = [...invocation.args];
  const path = (arg: string) => (arg === "-" || !arg ? arg : resolve(directory, arg));
  let files = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (files || !arg.startsWith("-")) args[i] = path(arg);
    else if (arg === "--") files = true;
    else if (arg.startsWith("--")) {
      const file = /^(--(?:output|temporary-directory|random-source|files0-from))(?:=(.*))?$/s.exec(
        arg,
      );

      if (file) {
        if (file[2] !== undefined) args[i] = file[1] + "=" + path(file[2]);
        else if (++i < args.length) args[i] = path(args[i]);
      } else if (values.has(arg)) i++;
    } else {
      for (let j = 1; j < arg.length; j++) {
        if (!options[name].includes(arg[j])) continue;

        const file = name === "sort" && (arg[j] === "o" || arg[j] === "T");

        if (j + 1 === arg.length) {
          i++;

          if (file && i < args.length) args[i] = path(args[i]);
        } else if (file) args[i] = arg.slice(0, j + 1) + path(arg.slice(j + 1));

        break;
      }
    }
  }

  return { ...invocation, args };
};
