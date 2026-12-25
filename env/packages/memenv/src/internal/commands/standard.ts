import type { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import { cp, mkdir, mv, rm } from "#/internal/commands/edit.ts";
import { grep } from "#/internal/commands/grep.ts";
import { du, find, ls } from "#/internal/commands/list.ts";
import { echo, printf, pwd } from "#/internal/commands/output.ts";
import { cat, head, tail } from "#/internal/commands/read.ts";
import { wc } from "#/internal/commands/wc.ts";
import type { Storage } from "#/internal/storage.ts";

const utilities: ReadonlyArray<Command.Command<FileSystemEnv.FileSystem | Storage>> = [
  echo,
  printf,
  pwd,
  cat,
  head,
  tail,
  mkdir,
  rm,
  cp,
  mv,
  ls,
  find,
  du,
  wc,
  grep,
];

export const standard = utilities.map(({ name, run }) => ({
  name,
  run: (invocation: Command.Invocation) =>
    run(invocation).pipe(
      Effect.catchTag("FileSystemError", (error) => diagnostic(name, error.message)),
    ),
}));
