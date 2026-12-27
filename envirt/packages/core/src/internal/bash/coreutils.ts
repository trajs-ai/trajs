import { resolve } from "node:path/posix";

import { FileHandleEnv, FileSystemEnv, FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Effect, Predicate, Stdio, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import * as Temp from "#/internal/temp.ts";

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

export const mktemp: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
  environment,
}) {
  const fail = (message: string) => diagnostic("mktemp", message);
  const temp = Temp.directory(environment);
  let type: FileSystemTypes.EntryType = "file";
  let quiet = false;
  let dryRun = false;
  let singleComponent = false;
  let parent: string | undefined;
  let suffix: string | undefined;
  let template: string | undefined;
  let operands = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (operands || arg === "-" || !arg.startsWith("-")) {
      if (template !== undefined) return yield* fail("extra operand: " + arg);

      template = arg;
    } else if (arg === "--") operands = true;
    else if (arg === "--directory") type = "directory";
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--quiet") quiet = true;
    else if (arg === "--tmpdir") parent = temp;
    else if (arg.startsWith("--tmpdir=")) parent = arg.slice(9) || temp;
    else if (arg.startsWith("--suffix=")) suffix = arg.slice(9);
    else if (arg === "--suffix") {
      if (++i === args.length) return yield* fail("missing argument for --suffix");

      suffix = args[i];
    } else {
      for (let j = 1; j < arg.length; j++) {
        const flag = arg[j];

        if (flag === "d") type = "directory";
        else if (flag === "u") dryRun = true;
        else if (flag === "q") quiet = true;
        else if (flag === "t") singleComponent = true;
        else if (flag === "p") {
          parent = arg.slice(j + 1) || args[++i];

          if (parent === undefined) return yield* fail("missing argument for -p");

          if (!parent) parent = temp;

          break;
        } else return yield* fail("invalid option: " + arg);
      }
    }
  }

  if (template === undefined) {
    template = "tmp.XXXXXXXXXX";
    parent ??= temp;
  }

  if (singleComponent) {
    if (template.includes("/")) return yield* fail("template contains a directory separator");

    parent = environment.TMPDIR || parent || temp;
  }

  if (parent !== undefined && template.startsWith("/"))
    return yield* fail("template must be relative with --tmpdir");

  const end = suffix === undefined ? template.lastIndexOf("X") + 1 : template.length;
  let start = end;

  while (template[start - 1] === "X") start--;

  if (end - start < 3) return yield* fail("too few X's in template: " + template);

  suffix ??= template.slice(end);

  if (suffix.includes("/")) return yield* fail("suffix contains a directory separator");

  const fs = yield* FileSystemEnv.FileSystemEnv;

  return yield* Temp.create(fs, directory, {
    type,
    parent,
    prefix: template.slice(0, start),
    length: end - start,
    suffix,
    dryRun,
  }).pipe(
    Effect.flatMap((name) => Command.write(name + "\n")),
    Effect.as(0),
    Effect.catchTag("FileSystemError", (error) =>
      quiet ? Effect.succeed(1) : fail(error.message),
    ),
  );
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
