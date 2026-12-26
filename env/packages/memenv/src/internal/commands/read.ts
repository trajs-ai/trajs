import { FileSystemEnv } from "@trajs/env";
import { Bytes, Effect, MutableList, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, type Input, lines } from "#/internal/commands/input.ts";
import { firstLines } from "#/internal/stdin.ts";
import { Storage } from "#/internal/storage.ts";

export const cat = Command.make("cat", {
  dependencies: [FileSystemEnv.FileSystemEnv],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const io = yield* Stdio.Stdio;
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const { flags, operands } = options(args);

    if (/[^n]/.test(flags)) return yield* diagnostic("cat", "invalid option");

    let status = 0;

    const source = Stream.fromArray(operands.length ? operands : ["-"]).pipe(
      Stream.flatMap((file) => {
        const { path, stream } = input(io, directory, file);

        return (stream ?? fs.read(path)).pipe(
          Stream.catchTag("FileSystemError", (error) => {
            status = 1;

            return Stream.fromEffectDrain(diagnostic("cat", error.message));
          }),
        );
      }),
    );

    if (!flags) yield* Command.write(source);
    else
      yield* source.pipe(
        Stream.mapAccum(
          () => ({ number: 1, start: true }),
          (state, data) => {
            const parts: Array<Uint8Array> = [];

            for (let offset = 0; offset < data.length;) {
              if (state.start) parts.push(Buffer.from(String(state.number++).padStart(6) + "\t"));

              const end = data.indexOf(10, offset);
              const next = end === -1 ? data.length : end + 1;

              parts.push(data.subarray(offset, next));
              state.start = end !== -1;
              offset = next;
            }

            return [state, [Bytes.concat(parts)]];
          },
        ),
        Command.write,
      );

    return status;
  }),
});

const bytes = (source: Input, count: number, head: boolean, relative: boolean) => {
  if (head !== relative) {
    return source.pipe(
      Stream.mapAccum(
        () => count,
        (left, data) => [
          Math.max(0, left - data.length),
          [
            {
              data: head ? data.subarray(0, left) : data.subarray(left),
              done: left <= data.length,
            },
          ],
        ],
      ),
      Stream.takeUntil(({ done }) => head && done),
      Stream.map(({ data }) => data),
    );
  }

  return source.pipe(
    Stream.mapAccum(
      () => ({ pending: MutableList.make<Uint8Array>(), size: 0 }),
      (state, data) => {
        MutableList.append(state.pending, data);
        state.size += data.length;

        const output: Array<Uint8Array> = [];

        while (state.size > count) {
          const first = MutableList.take(state.pending);

          if (first === MutableList.Empty) break;

          const length = Math.min(first.length, state.size - count);

          if (head) output.push(first.subarray(0, length));

          if (length < first.length) MutableList.prepend(state.pending, first.subarray(length));

          state.size -= length;
        }

        return [state, output];
      },
      { onHalt: ({ pending }) => (head ? [] : MutableList.takeAll(pending)) },
    ),
  );
};

const takeLines = (name: "head" | "tail") =>
  Command.make(name, {
    dependencies: [Storage],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      const io = yield* Stdio.Stdio;
      const files = yield* Storage;
      const { flags, values, operands, missing } = options(args, "nc");
      const head = name === "head";
      const raw = values.get("c") ?? values.get("n") ?? "10";
      const relative = raw.startsWith(head ? "-" : "+");
      const count = Math.max(0, Math.abs(Number(raw)) - Number(!head && relative));

      if (
        missing ||
        /[^qnc]/.test(flags) ||
        values.size > 1 ||
        !/^[+-]?\d+$/.test(raw) ||
        !Number.isSafeInteger(count)
      )
        return yield* diagnostic(name, "invalid count or option: " + raw);

      let first = true;
      let status = 0;

      const read = Effect.fnUntraced(function* (file: string) {
        const { path, stream } = input(io, directory, file);
        const source = stream ?? files.fs.read(path);

        if (operands.length > 1 && !flags.includes("q")) {
          if (!stream) yield* files.metadata(path);

          yield* Command.write(
            (first ? "" : "\n") + "==> " + (file === "-" ? "standard input" : file) + " <==\n",
          );
          first = false;
        }

        if (count === 0 && !relative) {
          if (!stream) yield* files.metadata(path);

          return;
        }

        if (values.has("c")) {
          if (!stream) {
            const { size } = yield* files.metadata(path);
            const offset = relative ? Math.max(0, size - count) : Math.min(size, count);

            return yield* Command.write(
              files.range(path, head ? 0 : size - offset, head ? offset : size),
            );
          }

          return yield* Command.write(bytes(stream, count, head, relative));
        }

        if (head && !relative) return yield* Command.write(firstLines(source, count));

        if (!head && !relative && !stream) return yield* Command.write(files.tail(path, count));

        const select = head
          ? Stream.dropRight(count)
          : relative
            ? Stream.drop(count)
            : Stream.takeRight(count);

        yield* lines(source.pipe(Stream.map((data) => ({ data })))).pipe(
          select,
          Stream.map(({ data }) => data),
          Command.write,
        );
      });

      for (const file of operands.length ? operands : ["-"]) {
        yield* read(file).pipe(
          Effect.catchTag("FileSystemError", (error) => {
            status = 1;

            return diagnostic(name, error.message);
          }),
        );
      }

      return status;
    }),
  });

export const head = takeLines("head");
export const tail = takeLines("tail");
