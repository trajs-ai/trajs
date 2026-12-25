import { basename, matchesGlob, resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, Stream } from "effect";

import * as Command from "#/Command.ts";
import { diagnostic, options } from "#/internal/cli.ts";
import { walk } from "#/internal/commands/input.ts";
import { Storage } from "#/internal/storage.ts";

export const ls = Command.make("ls", {
  dependencies: [FileSystemEnv.FileSystem],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const fs = yield* FileSystemEnv.FileSystem;
    const { flags, operands } = options(args);

    for (const name of operands.length ? operands : ["."]) {
      const path = resolve(directory, name);

      if ((yield* fs.stat(path)).type === "file") yield* Command.write(name + "\n");
      else {
        const entries = yield* fs.readDirectory(path);

        yield* Stream.fromArray(entries).pipe(
          Stream.filter(({ name }) => flags.includes("a") || !name.startsWith(".")),
          Stream.map(({ name }) => name + "\n"),
          Command.write,
        );
      }
    }

    return 0;
  }),
});

export const find = Command.make("find", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const storage = yield* Storage;
    const root = args.length && !args[0].startsWith("-") ? args[0] : undefined;
    let type: "file" | "directory" | undefined;
    let pattern: string | undefined;

    for (let i = root === undefined ? 0 : 1; i < args.length; i += 2) {
      const option = args[i];
      const value = args[i + 1];

      if (option === "-name" && value !== undefined) pattern = value;
      else if (option === "-type" && (value === "f" || value === "d")) {
        type = value === "f" ? "file" : "directory";
      } else return yield* diagnostic("find", `invalid expression: ${option}`);
    }

    yield* walk(storage, directory, root ?? ".", type).pipe(
      Stream.filter((name) => pattern === undefined || matchesGlob(basename(name), pattern)),
      Stream.map((name) => name + "\n"),
      Command.write,
    );

    return 0;
  }),
});

export const du = Command.make("du", {
  dependencies: [Storage],
  run: Effect.fnUntraced(function* ({ args, directory }) {
    const files = yield* Storage;
    const { operands } = options(args);

    for (const name of operands.length ? operands : ["."]) {
      const size = yield* files.usage(resolve(directory, name));

      yield* Command.write(`${size}\t${name}\n`);
    }

    return 0;
  }),
});
