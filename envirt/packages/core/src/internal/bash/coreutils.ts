import { resolve } from "node:path/posix";

import { FileHandleEnv, FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, Predicate, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";

export const ls: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
}) {
  const all = args[0] === "-a";
  const paths = all ? args.slice(1) : args;
  const targets = paths.length ? paths : ["."];
  const fs = yield* FileSystemEnv.FileSystemEnv;
  let status = 0;

  for (const target of targets) {
    const path = resolve(directory, target);

    status = yield* Effect.gen(function* () {
      const info = yield* fs.stat(path);

      if (info.type === "directory") {
        const entries = yield* fs.readDirectory(path);

        const names = entries
          .filter(({ name }) => all || !name.startsWith("."))
          .toSorted((left, right) => left.name.localeCompare(right.name))
          .map(({ name, type }) => name + (type === "directory" ? "/" : ""));

        if (names.length) yield* Command.write(names.join("\n") + "\n");
      } else {
        yield* Command.write(target + "\n");
      }

      return 0;
    }).pipe(Effect.catchTag("FileSystemError", (error) => diagnostic("ls", error.message)));
  }

  return status;
});

export const cat: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
}) {
  const fs = yield* FileSystemEnv.FileSystemEnv;
  const paths = args.length ? args : ["-"];
  let status = 0;

  for (const path of paths) {
    if (path === "-") {
      yield* Stdio.Stdio.use((io) => Stream.run(io.stdin, io.stdout({ endOnDone: false })));
      continue;
    }

    status = yield* fs.read(resolve(directory, path)).pipe(
      Command.write,
      Effect.as(0),
      Effect.catchTag("FileSystemError", (error) => diagnostic("cat", error.message)),
    );
  }

  return status;
});

export const mkdir: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
}) {
  const recursive = args[0] === "-p";
  const paths = recursive ? args.slice(1) : args;

  if (!paths.length) return yield* diagnostic("mkdir", "missing operand");

  const fs = yield* FileSystemEnv.FileSystemEnv;
  let status = 0;

  for (const target of paths) {
    status = yield* fs.makeDirectory(resolve(directory, target), { recursive }).pipe(
      Effect.as(0),
      Effect.catchTag("FileSystemError", (error) => diagnostic("mkdir", error.message)),
    );
  }

  return status;
});

export const rm: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
}) {
  const recursive =
    args.includes("-r") || args.includes("-R") || args.includes("-rf") || args.includes("-fr");

  const force = args.includes("-f") || args.includes("-rf") || args.includes("-fr");
  const paths = args.filter((arg) => !["-r", "-R", "-f", "-rf", "-fr"].includes(arg));

  if (!paths.length) return yield* diagnostic("rm", "missing operand");

  const fs = yield* FileSystemEnv.FileSystemEnv;
  let status = 0;

  for (const target of paths) {
    const path = resolve(directory, target);

    status = yield* fs.remove(path, { recursive }).pipe(
      Effect.as(0),
      Effect.catchTag("FileSystemError", (error) =>
        force && Predicate.isTagged(error.reason, "FileSystemNotFound")
          ? Effect.succeed(0)
          : diagnostic("rm", error.message),
      ),
    );
  }

  return status;
});

export const mv: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args: [source, target, ...extra],
  directory,
}) {
  if (source === undefined || target === undefined || extra.length)
    return yield* diagnostic("mv", "expected SOURCE DESTINATION");

  const fs = yield* FileSystemEnv.FileSystemEnv;

  return yield* fs.rename(resolve(directory, source), resolve(directory, target)).pipe(
    Effect.as(0),
    Effect.catchTag("FileSystemError", (error) => diagnostic("mv", error.message)),
  );
});

export const cp: Command.Run<FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv> =
  Effect.fnUntraced(function* ({ args: [source, target, ...extra], directory }) {
    if (source === undefined || target === undefined || extra.length)
      return yield* diagnostic("cp", "expected SOURCE DESTINATION");

    const from = resolve(directory, source);
    const to = resolve(directory, target);

    if (from === to) return yield* diagnostic("cp", `${source} and ${target} are the same file`);

    const fs = yield* FileSystemEnv.FileSystemEnv;
    const handles = yield* FileHandleEnv.FileHandleEnv;

    return yield* Effect.gen(function* () {
      if ((yield* fs.stat(from)).type !== "file")
        return yield* FileSystemError.typeMismatch(from, "file");

      const output = yield* handles.open(to, { access: "write" });

      yield* fs.read(from).pipe(Stream.runForEach((chunk) => output.write(chunk)));

      return 0;
    }).pipe(Effect.catchTag("FileSystemError", (error) => diagnostic("cp", error.message)));
  });
