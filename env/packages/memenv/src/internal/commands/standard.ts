import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

import * as Command from "#/Command.ts";
import { bash } from "#/internal/commands/bash.ts";
import { Storage } from "#/internal/storage.ts";
import type { Env } from "#/Memenv.ts";

export const standard: ReadonlyArray<Command.Command<Env | Storage>> = [
  bash,
  { ...bash, name: "sh" },
  ...["echo", "printf", "pwd"].map((name) =>
    Command.make(name, { run: () => Effect.die(`${name} not implemented`) }),
  ),
  ...["cat", "head", "tail", "mkdir", "rm", "mv", "cp"].map((name) =>
    Command.make(name, {
      dependencies: [FileSystemEnv.FileSystem],
      run: () => Effect.die(`${name} not implemented`),
    }),
  ),
  ...["grep", "find", "du", "wc", "ls"].map((name) =>
    Command.make(name, {
      dependencies: [Storage],
      run: () => Effect.die(`${name} not implemented`),
    }),
  ),
];
