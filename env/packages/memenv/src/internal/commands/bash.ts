import { resolve } from "node:path/posix";

import { FileSystemEnv, FileSystemError } from "@trajs/env";
import { Effect, Match } from "effect";
import { forEachChild, parse, type SyntaxNode } from "unbash";

import type * as Command from "#/Command.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import { parameter } from "#/internal/bash/parameter.ts";
import { type Execution, failure, type Services, type State } from "#/internal/bash/shell.ts";

const check = Match.type<SyntaxNode>().pipe(
  Match.discriminators("type")({
    Script: ({ errors }) => {
      if (errors?.length) throw new SyntaxError(errors[0].message);
    },
    Statement: ({ background }) => {
      if (background) throw new SyntaxError("unsupported background command");
    },
    ParameterExpansion: parameter,
  }),
  Match.discriminator("type")(
    "ProcessSubstitution",
    "ArithmeticExpansion",
    "ExtendedGlob",
    "BraceExpansion",
    (node) => {
      throw new SyntaxError(`unsupported expansion: ${node.text}`);
    },
  ),
  Match.orElse(() => undefined),
);

const validate = (node: SyntaxNode) => {
  check(node);
  forEachChild(node, validate);
};

type Builtin = (state: State, args: ReadonlyArray<string>) => Execution<never>;

const cd: Builtin = Effect.fnUntraced(function* (state, args) {
  const path = resolve(state.directory, args[0] ?? "/");
  const fs = yield* FileSystemEnv.FileSystem;

  if ((yield* fs.stat(path)).type !== "directory")
    return yield* FileSystemError.typeMismatch(path, "directory");

  state.directory = path;

  return 0;
});

const builtins = new Map<string, Builtin>([["cd", cd]]);

export const bash = <R>(lookup: (name: string) => Command.Run<R> | undefined) => {
  const execute = Interpreter.make<R>((name, state) => {
    const builtin = builtins.get(name);

    return builtin ? ({ args }) => builtin(state, args) : lookup(name);
  });

  const shell: Command.Command<Services<R>> = {
    name: "bash",
    run: (invocation) =>
      Effect.try(() => {
        const [option, source] = invocation.args;

        if (option !== "-c" || source === undefined) throw new SyntaxError("expected -c SCRIPT");

        const script = parse(source);

        validate(script);

        return script;
      }).pipe(
        Effect.matchEffect({
          onFailure: (error) => failure(String(error.cause), 2),
          onSuccess: (script) => execute(invocation, script),
        }),
      ),
  };

  return { shell, isBuiltin: (name: string) => builtins.has(name) };
};
