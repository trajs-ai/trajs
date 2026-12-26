import { basename, resolve } from "node:path/posix";

import { FileSystemEnv, type FileSystemError, type FileSystemTypes } from "@trajs/env";
import { Effect, Option, type Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import * as Command from "#/Command.ts";
import { compile } from "#/internal/bash/fields.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { walk } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

export const ls = Command.make("ls", {
  dependencies: [FileSystemEnv.FileSystemEnv],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const { flags, operands } = options(args);

    if (/[^aA1dRl]/.test(flags)) return yield* diagnostic("ls", "invalid option", 2);

    const long = flags.lastIndexOf("l") > flags.lastIndexOf("1");
    const recursive = flags.includes("R");
    const all = flags.includes("a");
    const folders: Array<string> = [];
    let first = true;
    let status = 0;

    const print = Effect.fnUntraced(function* (path: string, name: string) {
      if (!long) return yield* Command.write(name + "\n");

      const info = yield* fs.stat(path);
      const mode = info.type === "directory" ? "drwxr-xr-x" : "-rw-r--r--";
      const date = Option.getOrThrow(info.modifiedAt).toISOString().slice(0, 16).replace("T", " ");

      yield* Command.write(`${mode} 1 root root ${info.size} ${date} ${name}\n`);
    });

    const list = (
      name: string,
    ): Effect.Effect<void, FileSystemError | PlatformError, Stdio.Stdio> =>
      Effect.gen(function* () {
        const path = resolve(directory, name);
        const entries = yield* fs.readDirectory(path);

        if (recursive || operands.length > 1)
          yield* Command.write((first ? "" : "\n") + name + ":\n");

        first = false;

        if (long) yield* Command.write("total 0\n");

        if (all) {
          yield* print(path, ".");
          yield* print(resolve(path, ".."), "..");
        }

        const visible = entries.filter(
          ({ name }) => all || flags.includes("A") || !name.startsWith("."),
        );

        for (const entry of visible) yield* print(resolve(path, entry.name), entry.name);

        if (recursive) {
          for (const entry of visible) {
            if (entry.type === "directory") yield* list(name.replace(/\/$/, "") + "/" + entry.name);
          }
        }
      });

    for (const name of operands.length
      ? operands.toSorted((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
      : ["."]) {
      const path = resolve(directory, name);

      const info = yield* fs
        .stat(path)
        .pipe(
          Effect.catchTag("FileSystemError", (error) =>
            diagnostic("ls", error.message, 2).pipe(Effect.as(undefined)),
          ),
        );

      if (!info) status = 2;
      else if (info.type === "directory" && !flags.includes("d")) folders.push(name);
      else {
        yield* print(path, name);
        first = false;
      }
    }

    for (const name of folders) yield* list(name);

    return status;
  }),
});

const compileName = Option.liftThrowable(compile);

export const find = Command.make("find", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const storage = yield* Storage;
    const roots: Array<string> = [];
    let type: FileSystemTypes.EntryType | undefined;
    let pattern: string | undefined;
    let depth: number | undefined;
    let size: string | undefined;

    for (const arg of args) {
      if (arg.startsWith("-")) break;
      roots.push(arg);
    }

    for (let i = roots.length; i < args.length; i += 2) {
      const option = args[i];
      const value = args[i + 1];

      if (value === undefined) return yield* diagnostic("find", "missing argument: " + option);

      if (option === "-name" && pattern === undefined) pattern = value;
      else if (option === "-type" && type === undefined && (value === "f" || value === "d"))
        type = value === "f" ? "file" : "directory";
      else if (option === "-maxdepth" && depth === undefined && /^\d+$/.test(value))
        depth = Number(value);
      else if (option === "-size" && size === undefined && /^[+-]?\d+c$/.test(value)) size = value;
      else return yield* diagnostic("find", `invalid expression: ${option} ${value}`);
    }

    const regex =
      pattern === undefined ? undefined : compileName([{ kind: "glob", text: pattern }]);

    if (regex && Option.isNone(regex)) return yield* diagnostic("find", "invalid pattern");

    for (const root of roots.length ? roots : ["."]) {
      yield* walk(storage, directory, root, type, depth, size).pipe(
        Stream.filter((name) => !regex || regex.value.test(basename(name))),
        Stream.map((name) => name + "\n"),
        Command.write,
      );
    }

    return 0;
  }),
});
