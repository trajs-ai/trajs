import { resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, Stdio } from "effect";
import type { Command } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import {
  child,
  type Execution,
  failure,
  type Lookup,
  type State,
  value,
} from "#/internal/bash/shell.ts";

export const simple = <R>(
  lookup: Lookup<R>,
  expand: Expand<R>,
  state: State,
  node: Command,
): Execution<R> =>
  Effect.gen(function* () {
    state.substitution = undefined;

    const words = node.name ? [node.name, ...node.args] : [];
    const fields: Array<string> = [];

    for (const word of words) {
      if (word.type === "Word") {
        for (const field of yield* expand(state, word)) fields.push(field);
      } else fields.push(word.text);
    }

    const [program, ...args] = fields;
    const local = program !== undefined && node.prefix.length ? child(state) : state;
    const environment = new Map<string, string>();

    for (const key of state.exported) {
      environment.set(key, value(state, key));
    }

    for (const item of node.prefix) {
      if (item.type !== "Assignment") continue;

      if (item.value.type !== "Word" || item.index)
        return yield* failure("unsupported array assignment", 2);

      const [text] = yield* expand(local, item.value, true);
      const assigned = (item.append ? value(local, item.name) : "") + text;

      local.variables.set(item.name, assigned);
      environment.set(item.name, assigned);
    }

    if (program === undefined) return state.substitution ?? 0;

    if (program === "cd") {
      const path = resolve(state.directory, args[0] ?? "/");
      const fs = yield* FileSystemEnv.FileSystem;

      if ((yield* fs.stat(path)).type !== "directory")
        return yield* FileSystemError.typeMismatch(path, "directory");

      state.directory = path;

      return 0;
    }

    const run = lookup(program);

    if (!run) return yield* failure(`${program}: command not found`, 127);

    const io = yield* Stdio.Stdio;

    return yield* run({
      args,
      directory: state.directory,
      environment: Object.fromEntries(environment),
    }).pipe(
      Effect.provideService(Stdio.Stdio, { ...io, args: Effect.succeed(args) }),
      Effect.scoped,
    );
  });
