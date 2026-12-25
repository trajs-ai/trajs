import { basename, resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, type Input } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

const edit = (name: "mkdir" | "rm") =>
  Command.make(name, {
    dependencies: [FileSystemEnv.FileSystem],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      const fs = yield* FileSystemEnv.FileSystem;
      const { flags, operands } = options(args);

      if (!operands.length) return yield* diagnostic(name, "missing operand");

      for (const file of operands) {
        const path = resolve(directory, file);

        if (name === "mkdir") yield* fs.makeDirectory(path, { recursive: flags.includes("p") });
        else {
          yield* fs
            .remove(path, { recursive: /[rR]/.test(flags) })
            .pipe(
              Effect.catchReason("FileSystemError", "FileSystemNotFound", (reason) =>
                flags.includes("f")
                  ? Effect.void
                  : Effect.fail(FileSystemError.notFound(reason.path)),
              ),
            );
        }
      }

      return 0;
    }),
  });

const copy = Effect.fnUntraced(function* (files: Storage, source: string, target: string) {
  const io = yield* Stdio.Stdio;
  const { stream } = input(io, "/", source);

  if (target === "/dev/null" || target === "/dev/stdout") {
    const data: Input = stream ?? files.fs.read(source);

    if (target === "/dev/null") return yield* data.pipe(Stream.runDrain);

    return yield* data.pipe(Command.write);
  }

  if (!stream) return yield* files.copy(source, target);

  yield* files.fs.write(target, new Uint8Array());
  yield* stream.pipe(Stream.runForEach((data) => files.append(target, data)));
});

const transfer = (name: "mv" | "cp") =>
  Command.make(name, {
    dependencies: [Storage],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      if (args.length !== 2) return yield* diagnostic(name, "expected source and destination");

      const files = yield* Storage;
      const { fs } = files;
      const source = resolve(directory, args[0]);
      const destination = resolve(directory, args[1]);

      const info = yield* fs
        .stat(destination)
        .pipe(Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.undefined));

      const target =
        info?.type === "directory" ? resolve(destination, basename(source)) : destination;

      if (source === target) return yield* diagnostic(name, "source and destination are the same");

      if (name === "mv") yield* fs.rename(source, target);
      else yield* copy(files, source, target);

      return 0;
    }),
  });

export const mkdir = edit("mkdir");
export const rm = edit("rm");
export const mv = transfer("mv");
export const cp = transfer("cp");
