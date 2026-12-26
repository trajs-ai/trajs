import { resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect } from "effect";

import * as Command from "#/Command.ts";
import { test } from "#/internal/bash/condition.ts";
import { echo, printf, pwd } from "#/internal/bash/output.ts";
import { type Evaluation, failure, type State, unsupported } from "#/internal/bash/shell.ts";
import { readLine } from "#/internal/stdin.ts";

type Builtin = (
  state: State,
  invocation: Command.Invocation,
  persist: (name: string) => void,
) => Evaluation;

const cd: Builtin = Effect.fnUntraced(function* (state, { args }) {
  const previous = args[0] === "-";

  const target = previous
    ? state.variables.get("OLDPWD")
    : (args[0] ?? state.variables.get("HOME") ?? "/");

  if (target === undefined) return yield* failure("cd: OLDPWD not set");

  const path = resolve(state.directory, target);
  const fs = yield* FileSystemEnv.FileSystemEnv;

  if ((yield* fs.stat(path)).type !== "directory")
    return yield* FileSystemError.typeMismatch(path, "directory");

  state.variables.set("OLDPWD", state.directory);
  state.directory = path;

  if (previous) yield* Command.write(path + "\n");

  return 0;
});

const exportVariables: Builtin = Effect.fnUntraced(function* (state, { args }, persist) {
  let status = 0;

  for (const arg of args) {
    const match = /^([a-zA-Z_]\w*)(?:(\+?=)(.*))?$/s.exec(arg);

    if (!match) {
      status = yield* failure(`export: ${arg}: not a valid identifier`);
      continue;
    }

    const [, name, operator, text] = match;

    if (operator) {
      const prefix = operator === "+=" ? (state.variables.get(name) ?? "") : "";

      state.variables.set(name, prefix + text);
    }

    state.exported.add(name);
    persist(name);
  }

  return status;
});

const jump =
  (kind: "break" | "continue"): Builtin =>
  (state, { args }) => {
    if (!state.frame.loops) return failure(`${kind}: only meaningful in a loop`, 0);

    const count = args[0]?.trim() ?? "1";

    if (!/^[+-]?\d+$/.test(count) || args.length > 1) {
      const status = args.length > 1 ? 1 : 2;
      const message = args.length > 1 ? "too many arguments" : "numeric argument required";

      state.control = { kind: "exit", status };

      return failure(`${kind}: ${message}`, status);
    }

    const levels = Number(count);

    if (levels < 1) {
      state.control = { kind: "break", levels: state.frame.loops };

      return failure(`${kind}: invalid loop count`, 1);
    }

    state.control = { kind, levels: Math.min(levels, state.frame.loops) };

    return Effect.succeed(0);
  };

const finish =
  (kind: "return" | "exit"): Builtin =>
  (state, { args }) => {
    if (kind === "return" && !state.frame.inFunction)
      return failure("return: not in a function", 2);

    if (args.length > 1) return failure(`${kind}: too many arguments`, 1);

    if (args.length && !/^[+-]?\d+$/.test(args[0])) {
      state.control = { kind, status: 2 };

      return failure(`${kind}: numeric argument required`, 2);
    }

    const status = args.length ? Number(BigInt.asUintN(8, BigInt(args[0]))) : state.status;

    state.control = { kind, status };

    return Effect.succeed(status);
  };

const read: Builtin = Effect.fnUntraced(function* (state, { args }) {
  const raw = args[0] === "-r";
  const names = raw ? args.slice(1) : args;
  const ifs = state.variables.get("IFS") ?? " \t\n";

  if (ifs && ifs !== " \t\n") return yield* unsupported("custom IFS");

  if (names.some((name) => !/^[a-zA-Z_]\w*$/.test(name)))
    return yield* failure("read: expected variable name", 2);

  let text = "";
  let complete = false;

  while (true) {
    const line = yield* readLine;

    if (line === undefined) break;

    complete = line.endsWith("\n");

    const part = complete ? line.slice(0, -1) : line;

    if (!raw && complete && /(?:^|[^\\])(?:\\\\)*\\$/.test(part)) {
      text += part.slice(0, -1);
      complete = false;
      continue;
    }

    text += part;
    break;
  }

  const decode = (s: string) => (raw ? s : s.replace(/\\(.)/gs, "$1"));

  if (!names.length) state.variables.set("REPLY", decode(text));
  else if (!ifs) {
    state.variables.set(names[0], decode(text));

    for (const name of names.slice(1)) state.variables.set(name, "");
  } else {
    const words = raw ? /[^ \t]+/g : /(?:\\.|[^ \t\\]|\\$)+/g;
    let index = 0;
    let start: number | undefined;
    let end = 0;

    for (const part of text.matchAll(words)) {
      if (index < names.length - 1) state.variables.set(names[index++], decode(part[0]));
      else {
        start ??= part.index;
        end = part.index + part[0].length;
      }
    }

    while (index < names.length - 1) state.variables.set(names[index++], "");
    state.variables.set(names[index], decode(text.slice(start, end)));
  }

  return Number(!complete);
});

export const builtins = new Map<string, Builtin>([
  ["cd", cd],
  ["echo", (_, invocation) => echo(invocation)],
  ["printf", (_, invocation) => printf(invocation)],
  ["pwd", (_, invocation) => pwd(invocation)],
  ["export", exportVariables],
  [":", () => Effect.succeed(0)],
  ["true", () => Effect.succeed(0)],
  ["false", () => Effect.succeed(1)],
  ["break", jump("break")],
  ["continue", jump("continue")],
  ["exit", finish("exit")],
  ["return", finish("return")],
  ["read", read],
  ["test", (state, { args }) => test(state, args)],
  [
    "[",
    (state, { args }) =>
      args.at(-1) === "]" ? test(state, args.slice(0, -1)) : failure("[: missing ]", 2),
  ],
]);
