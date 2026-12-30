import { ProcessError, ShellEnv } from "@trajs/env";
import { Effect, Layer } from "effect";
import { parse, type Word } from "unbash";

import type * as Command from "#/Command.ts";

const literal = (word: Word): string | undefined => {
  if (/^(?:\w+=)?~/.test(word.text)) return;

  for (const part of word.parts ?? []) {
    if (part.type === "Literal" || part.type === "SingleQuoted" || part.type === "AnsiCQuoted") {
      continue;
    }

    if (part.type !== "DoubleQuoted" || part.parts.some((child) => child.type !== "Literal")) {
      return;
    }
  }

  return word.value;
};

const intercept = <R>(script: string, commands: ReadonlyMap<string, Command.Command<R>>) => {
  const ast = parse(script);
  const [statement] = ast.commands;

  if (ast.errors?.length || ast.commands.length !== 1 || statement.background) return;

  let command = statement.command;
  let directory: string | undefined;

  if (command.type === "AndOr") {
    const [cd, next] = command.commands;

    if (
      command.commands.length !== 2 ||
      command.operators[0] !== "&&" ||
      cd.type !== "Command" ||
      cd.name?.text !== "cd" ||
      cd.prefix.length ||
      cd.suffix.length !== 1 ||
      cd.suffix[0].type !== "Word"
    ) {
      return;
    }

    directory = literal(cd.suffix[0]);

    if (!directory || directory.startsWith("-") || /[\t\r\n]/.test(directory)) return;

    command = next;
  }

  if (command.type !== "Command" || !command.name || command.prefix.length) return;

  const registered = commands.get(command.name.text);

  if (!registered) return;

  const args: Array<string> = [];

  let stdin: string | undefined;

  for (const item of command.suffix) {
    if (item.type === "Word") {
      const value = literal(item);

      if (value === undefined) return;

      args.push(value);
    } else if (
      item.type === "HereDoc" &&
      item.operator === "<<" &&
      !item.descriptor &&
      item.closing &&
      stdin === undefined
    ) {
      stdin = item.body.text;
    } else {
      return;
    }
  }

  return registered.run({ args, stdin: stdin ?? "", directory });
};

export const layer = <R extends ReadonlyArray<unknown>>({
  commands,
}: {
  readonly commands: { readonly [K in keyof R]: Command.Command<R[K]> };
}): Layer.Layer<ShellEnv.ShellEnv, ProcessError, ShellEnv.ShellEnv | R[number]> =>
  Layer.effect(
    ShellEnv.ShellEnv,
    Effect.gen(function* () {
      const host = yield* ShellEnv.ShellEnv;
      const context = yield* Effect.context<R[number]>();
      const registry = new Map<string, Command.Command<R[number]>>();

      for (const command of commands) {
        if (!/^\w[\w.+-]*$/.test(command.name)) {
          return yield* ProcessError.failed(command.name, "Invalid virtual command name");
        }

        if (registry.has(command.name)) {
          return yield* ProcessError.failed(command.name, "Duplicate virtual command");
        }

        registry.set(command.name, command);
      }

      if (registry.size === 0) return host;

      return {
        run: (request) =>
          Effect.suspend(
            () =>
              intercept(request.script, registry)?.pipe(Effect.provideContext(context)) ??
              host.run(request),
          ),
      };
    }),
  );
