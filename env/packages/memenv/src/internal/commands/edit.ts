import { basename, resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { input, type Input } from "#/internal/commands/input.ts";
import { readLine } from "#/internal/stdin.ts";
import { Storage } from "#/internal/storage.ts";

const stat = (fs: FileSystemEnv.FileSystemEnv, path: string) =>
  fs
    .stat(path)
    .pipe(Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.undefined));

const edit = (name: "mkdir" | "rm") =>
  Command.make(name, {
    dependencies: [FileSystemEnv.FileSystemEnv],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const { flags, operands } = options(args);
      const force = flags.lastIndexOf("f") > flags.lastIndexOf("i");
      const recursive = /[rR]/.test(flags);

      if ((name === "mkdir" ? /[^p]/ : /[^firR]/).test(flags))
        return yield* diagnostic(name, "invalid option");

      if (!operands.length && !force) return yield* diagnostic(name, "missing operand");

      const change = Effect.fnUntraced(function* (file: string) {
        const path = resolve(directory, file);

        if (name === "mkdir")
          return yield* fs.makeDirectory(path, { recursive: flags.includes("p") });

        const entry = yield* stat(fs, path);

        if (!entry) {
          if (force) return;

          return yield* FileSystemError.notFound(file);
        }

        if (!recursive && entry.type === "directory")
          return yield* FileSystemError.typeMismatch(file, "file");

        if (!force && flags.includes("i")) {
          yield* Command.write("rm: remove '" + file + "'? ", { stream: "stderr" });

          if (!/^[yY]/.test((yield* readLine) ?? "")) return;
        }

        yield* fs.remove(path, { recursive });
      });

      let status = 0;

      for (const file of operands) {
        yield* change(file).pipe(
          Effect.catchTag("FileSystemError", (error) => {
            status = 1;

            return diagnostic(name, error.message);
          }),
        );
      }

      return status;
    }),
  });

const copy = Effect.fnUntraced(function* (
  files: Storage,
  source: string,
  target: string,
  recursive: boolean,
  skip: boolean,
) {
  const io = yield* Stdio.Stdio;
  const { stream } = input(io, "/", source);

  if (target === "/dev/null" || target === "/dev/stdout") {
    const data: Input = stream ?? files.fs.read(source);

    if (target === "/dev/null") return yield* data.pipe(Stream.runDrain);

    return yield* data.pipe(Command.write);
  }

  if (stream) {
    yield* files.fs.write(target, new Uint8Array());

    return yield* stream.pipe(Stream.runForEach((data) => files.append(target, data)));
  }

  if (!recursive || (yield* files.fs.stat(source)).type === "file")
    return yield* files.copy(source, target);

  if (source === "/" || target.startsWith(source + "/"))
    return yield* FileSystemError.invalidPath(target);

  yield* files.walk(source).pipe(
    Stream.runForEach(
      Effect.fnUntraced(function* (entry) {
        const path = target + entry.slice(source.length);

        if ((yield* files.fs.stat(entry)).type === "directory")
          return yield* files.fs.makeDirectory(path, { recursive: true });

        if (skip && (yield* stat(files.fs, path))?.type === "file") return;

        yield* files.copy(entry, path);
      }),
    ),
  );
});

const transfer = (name: "mv" | "cp") =>
  Command.make(name, {
    dependencies: [Storage],
    run: Effect.fnUntraced(function* ({ args, directory }) {
      const { flags, operands } = options(args);

      if ((name === "cp" ? /[^rRnf]/ : /[^nf]/).test(flags))
        return yield* diagnostic(name, "invalid option: " + args[0]);

      if (operands.length < 2) return yield* diagnostic(name, "expected source and destination");

      const files = yield* Storage;
      const destination = resolve(directory, operands[operands.length - 1]);
      const folder = (yield* stat(files.fs, destination))?.type === "directory";
      const skip = flags.lastIndexOf("n") > flags.lastIndexOf("f");

      if (operands.length > 2 && !folder)
        return yield* diagnostic(name, destination + ": not a directory");

      const move = Effect.fnUntraced(function* (file: string) {
        const source = resolve(directory, file);
        const target = folder ? resolve(destination, basename(source)) : destination;

        if (source === target) return yield* diagnostic(name, file + ": same file");

        if (skip && (yield* stat(files.fs, target))?.type === "file") {
          yield* files.fs.stat(source);

          return 0;
        }

        if (name === "mv") yield* files.move(source, target);
        else yield* copy(files, source, target, /[rR]/.test(flags), skip);

        return 0;
      });

      let status = 0;

      for (const file of operands.slice(0, -1)) {
        const code = yield* move(file).pipe(
          Effect.catchTag("FileSystemError", (error) => diagnostic(name, error.message)),
        );

        if (code) status = code;
      }

      return status;
    }),
  });

export const mkdir = edit("mkdir");
export const rm = edit("rm");
export const mv = transfer("mv");
export const cp = transfer("cp");
