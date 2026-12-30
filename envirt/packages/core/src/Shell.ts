import { type ProcessError, ShellEnv } from "@trajs/env";
import { Effect, Layer, Option } from "effect";
import { parse, type PipelineNode, type Word, type WordPart } from "unbash";

import type * as Command from "#/Command.ts";
import * as Registry from "#/internal/registry.ts";

const isLiteralPart = (part: WordPart): boolean =>
  part.type === "Literal" ||
  part.type === "SingleQuoted" ||
  part.type === "AnsiCQuoted" ||
  (part.type === "DoubleQuoted" && part.parts.every((child) => child.type === "Literal"));

const isLiteral = (word: Word): boolean =>
  !/^(?:\w+=)?~/.test(word.text) && (word.parts?.every(isLiteralPart) ?? true);

const matchScript = (script: string, registry: Registry.Registry) => {
  const { commands, errors } = parse(script);
  const [statement] = commands;

  if (errors?.length || commands.length !== 1 || statement.background) return Option.none();

  const { command } = statement;

  if (command.type !== "AndOr") return matchCommand(command, registry);

  if (command.commands.length !== 2 || command.operators[0] !== "&&") return Option.none();

  const [cd, next] = command.commands;

  if (cd.type !== "Command" || cd.name?.text !== "cd" || cd.prefix.length > 0) return Option.none();

  const [path] = cd.suffix;

  if (cd.suffix.length !== 1 || path.type !== "Word" || !isLiteral(path)) return Option.none();

  const directory = path.value;

  if (!directory || directory.startsWith("-") || /[\t\r\n]/.test(directory)) return Option.none();

  return matchCommand(next, registry, directory);
};

const matchCommand = (
  command: PipelineNode,
  registry: Registry.Registry,
  directory?: string,
): Option.Option<{
  readonly run: Command.Command["run"];
  readonly invocation: Command.Invocation;
}> => {
  if (command.type !== "Command" || !command.name || command.prefix.length > 0) {
    return Option.none();
  }

  const run = registry.get(command.name.text);

  if (run === undefined) return Option.none();

  const args: Array<string> = [];
  let stdin: string | undefined;

  for (const item of command.suffix) {
    if (item.type === "Word") {
      if (!isLiteral(item)) return Option.none();

      args.push(item.value);
      continue;
    }

    if (
      item.type !== "HereDoc" ||
      item.operator !== "<<" ||
      item.descriptor ||
      !item.closing ||
      stdin !== undefined
    ) {
      return Option.none();
    }

    stdin = item.body.text;
  }

  return Option.some({
    run,
    invocation: { args, stdin: stdin ?? "", directory },
  });
};

const make = Effect.fnUntraced(function* <R>(commands: ReadonlyArray<Command.Command<R>>) {
  const host = yield* ShellEnv.ShellEnv;

  if (commands.length === 0) return host;

  const registry = yield* Registry.make(commands);

  return {
    run: (request) =>
      Effect.suspend(() =>
        matchScript(request.script, registry).pipe(
          Option.match({
            onNone: () => host.run(request),
            onSome: ({ run, invocation }) => run(invocation),
          }),
        ),
      ),
  } satisfies ShellEnv.ShellEnv;
});

export const layer = <R extends ReadonlyArray<unknown>>({
  commands,
}: {
  readonly commands: { readonly [K in keyof R]: Command.Command<R[K]> };
}): Layer.Layer<ShellEnv.ShellEnv, ProcessError, ShellEnv.ShellEnv | R[number]> =>
  Layer.effect(ShellEnv.ShellEnv, make<R[number]>(commands));
