import { Effect, Match } from "effect";
import { forEachChild, parse, type SyntaxNode } from "unbash";

import type * as Command from "#/Command.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import { parameter } from "#/internal/bash/parameter.ts";
import { failure, type Lookup, type Services } from "#/internal/bash/shell.ts";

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

export const bash = <R>(lookup: Lookup<R>): Command.Command<Services<R>> => {
  const execute = Interpreter.make(lookup);

  return {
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
};
