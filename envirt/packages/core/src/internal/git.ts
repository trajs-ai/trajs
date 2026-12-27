import { basename, resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

import type * as Command from "#/Command.ts";
import * as Git from "#/Git.ts";
import * as Cli from "#/internal/cli.ts";

const usage = () =>
  Cli.diagnostic(
    "git",
    "usage: git init | clone [--depth N] <url> [directory] | add <path> | commit -m <message> | status | log [--oneline]",
    2,
  );

const capture = <A>(effect: Effect.Effect<A, Git.GitError>) =>
  effect.pipe(
    Effect.map((value) => ({ value })),
    Effect.catchTag("GitError", (error) =>
      Cli.diagnostic("git", error.message).pipe(Effect.as(undefined)),
    ),
  );

export const run: Command.Run<FileSystemEnv.FileSystemEnv> = Effect.fnUntraced(function* ({
  args,
  directory,
  environment,
}) {
  const [operation, ...rest] = args;
  const git = yield* Git.client;

  if (operation === "init" && rest.length === 0) {
    const result = yield* capture(git.init({ dir: directory }));

    if (result === undefined) return 1;

    yield* Cli.write(`Initialized empty Git repository in ${directory}/.git\n`);

    return 0;
  }

  if (operation === "clone") {
    const depthIndex = rest.indexOf("--depth");
    const depth = depthIndex === -1 ? undefined : Number(rest[depthIndex + 1]);

    const cloneArgs =
      depthIndex === -1
        ? rest
        : rest.filter((_, index) => index !== depthIndex && index !== depthIndex + 1);

    const [url, target] = cloneArgs;

    const validDepth =
      depthIndex === -1 || (Number.isInteger(depth) && depth !== undefined && depth >= 1);

    if (!url || cloneArgs.length > 2 || !validDepth) return yield* usage();

    const directoryName = target ?? basename(new URL(url).pathname).replace(/\.git$/, "");
    const directoryPath = resolve(directory, directoryName);

    const result = yield* capture(
      git.clone({ dir: directoryPath, url, depth, singleBranch: depth !== undefined }),
    );

    if (result === undefined) return 1;

    yield* Cli.write(`Cloned ${url} into ${directoryPath}\n`);

    return 0;
  }

  if (operation === "add" && rest.length > 0) {
    const result = yield* capture(
      Effect.forEach(rest, (filepath) => git.add({ dir: directory, filepath })),
    );

    return result === undefined ? 1 : 0;
  }

  if (operation === "commit" && rest[0] === "-m" && rest.length >= 2) {
    const message = rest.slice(1).join(" ");

    const result = yield* capture(
      git.commit({
        dir: directory,
        message,
        author: {
          name: environment.GIT_AUTHOR_NAME ?? environment.USER ?? "envirt",
          email: environment.GIT_AUTHOR_EMAIL ?? "envirt@localhost",
        },
      }),
    );

    if (result === undefined) return 1;

    yield* Cli.write(`[${result.value.slice(0, 7)}] ${message}\n`);

    return 0;
  }

  if (operation === "status" && rest.length === 0) {
    const result = yield* capture(git.statusMatrix({ dir: directory }));

    if (result === undefined) return 1;

    const matrix = result.value;
    const changed = matrix.filter(([, head, workdir, stage]) => head !== workdir || head !== stage);

    if (changed.length === 0) {
      yield* Cli.write("nothing to commit, working tree clean\n");

      return 0;
    }

    yield* Cli.write(
      changed
        .map(([filepath, head, workdir, stage]) => {
          if (head === 0 && stage === 0 && workdir === 2) return `?? ${filepath}`;

          return `${stage === head ? " " : "M"}${workdir === head ? " " : "M"} ${filepath}`;
        })
        .join("\n") + "\n",
    );

    return 0;
  }

  if (
    operation === "log" &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === "--oneline"))
  ) {
    const result = yield* capture(git.log({ dir: directory }));

    if (result === undefined) return 1;

    yield* Cli.write(
      result.value
        .map(({ oid, commit }) => `${oid.slice(0, 7)} ${commit.message.trim()}`)
        .join("\n") + "\n",
    );

    return 0;
  }

  return yield* usage();
});
