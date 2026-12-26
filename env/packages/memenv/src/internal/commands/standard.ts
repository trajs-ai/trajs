import type { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

import type * as Command from "#/Command.ts";
import { diagnostic } from "#/internal/cli.ts";
import { cp, mkdir, mv, rm } from "#/internal/commands/edit.ts";
import { basename, dirname } from "#/internal/commands/files.ts";
import { grep } from "#/internal/commands/grep.ts";
import { find, ls } from "#/internal/commands/list.ts";
import { echo, printf, pwd } from "#/internal/commands/output.ts";
import { cat, head, tail } from "#/internal/commands/read.ts";
import { cut, sort, tr, uniq } from "#/internal/commands/text.ts";
import { wc } from "#/internal/commands/wc.ts";
import type { Storage } from "#/internal/storage.ts";

const utilities: ReadonlyArray<Command.Command<FileSystemEnv.FileSystemEnv | Storage>> = [
  echo,
  printf,
  pwd,
  basename,
  dirname,
  cat,
  head,
  tail,
  mkdir,
  rm,
  cp,
  mv,
  ls,
  find,
  cut,
  sort,
  uniq,
  tr,
  wc,
  grep,
];

export const standard = utilities.map(({ name, run }) => ({
  name,
  run: (invocation: Command.Invocation) =>
    run(invocation).pipe(
      Effect.catchTag("FileSystemError", (error) =>
        diagnostic(name, error.message, name === "sort" ? 2 : 1),
      ),
    ),
}));
