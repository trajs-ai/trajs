import { resolve } from "node:path/posix";

import { FileHandleEnv, FileSystemEnv, FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Effect, Stdio, Stream } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic, forEachPath, write } from "#/internal/cli.ts";
import * as Temp from "#/internal/temp.ts";

type Run = Command.Run<FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv>;

const ls: Run = Effect.fnUntraced(function* ({ args, directory }) {
  const all = args[0] === "-a";
  const paths = all ? args.slice(1) : args;
  const fs = yield* FileSystemEnv.FileSystemEnv;

  return yield* forEachPath(
    "ls",
    paths.length ? paths : ["."],
    Effect.fnUntraced(function* (target) {
      const path = resolve(directory, target);
      const info = yield* fs.stat(path);

      if (info.type !== "directory") return yield* write(target + "\n");

      const entries = yield* fs.readDirectory(path);

      const names = entries
        .filter(({ name }) => all || !name.startsWith("."))
        .toSorted((left, right) => left.name.localeCompare(right.name))
        .map(({ name, type }) => name + (type === "directory" ? "/" : ""));

      if (names.length) yield* write(names.join("\n") + "\n");
    }),
  );
});

const cat: Run = Effect.fnUntraced(function* ({ args, directory }) {
  const fs = yield* FileSystemEnv.FileSystemEnv;
  const { stdin } = yield* Stdio.Stdio;

  return yield* forEachPath("cat", args.length ? args : ["-"], (path) =>
    path === "-" ? write(stdin) : fs.read(resolve(directory, path)).pipe(write),
  );
});

const mkdir: Run = Effect.fnUntraced(function* ({ args, directory }) {
  const recursive = args[0] === "-p";
  const paths = recursive ? args.slice(1) : args;

  if (!paths.length) return yield* diagnostic("mkdir", "missing operand");

  const fs = yield* FileSystemEnv.FileSystemEnv;

  return yield* forEachPath("mkdir", paths, (path) =>
    fs.makeDirectory(resolve(directory, path), { recursive }),
  );
});

const mktemp: Run = Effect.fnUntraced(function* ({ args, directory, environment }) {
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
    Effect.flatMap((name) => write(name + "\n")),
    Effect.as(0),
    Effect.catchTag("FileSystemError", (error) =>
      quiet ? Effect.succeed(1) : fail(error.message),
    ),
  );
});

const rm: Run = Effect.fnUntraced(function* ({ args, directory }) {
  const paths: Array<string> = [];
  let recursive = false;
  let force = false;
  let operands = false;

  for (const arg of args) {
    if (operands || arg === "-" || !arg.startsWith("-")) paths.push(arg);
    else if (arg === "--") operands = true;
    else if (/^-[frR]+$/.test(arg)) {
      recursive ||= /[rR]/.test(arg);
      force ||= arg.includes("f");
    } else return yield* diagnostic("rm", "invalid option: " + arg);
  }

  if (!paths.length) return force ? 0 : yield* diagnostic("rm", "missing operand");

  const fs = yield* FileSystemEnv.FileSystemEnv;

  return yield* forEachPath("rm", paths, (path) => {
    const remove = fs.remove(resolve(directory, path), { recursive });

    return force
      ? remove.pipe(Effect.catchReason("FileSystemError", "FileSystemNotFound", () => Effect.void))
      : remove;
  });
});

const transfer = (name: "cp" | "mv"): Run =>
  Effect.fnUntraced(
    function* ({ args, directory }) {
      if (args.length !== 2) return yield* diagnostic(name, "expected SOURCE DESTINATION");

      const [source, target] = args;
      const from = resolve(directory, source);
      const to = resolve(directory, target);
      const fs = yield* FileSystemEnv.FileSystemEnv;

      if (name === "mv") return yield* fs.rename(from, to).pipe(Effect.as(0));

      if (from === to) return yield* diagnostic(name, `${source} and ${target} are the same file`);

      if ((yield* fs.stat(from)).type !== "file")
        return yield* FileSystemError.typeMismatch(from, "file");

      const handles = yield* FileHandleEnv.FileHandleEnv;
      const output = yield* handles.open(to, { access: "write" });

      yield* fs.read(from).pipe(Stream.runForEach((chunk) => output.write(chunk)));

      return 0;
    },
    Effect.catchTag("FileSystemError", (error) => diagnostic(name, error.message)),
  );

export const coreutils = { ls, cat, mkdir, mktemp, rm, mv: transfer("mv"), cp: transfer("cp") };
