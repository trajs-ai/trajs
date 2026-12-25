import { Effect } from "effect";
import { parse } from "unbash";

import type * as Command from "#/Command.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import { failure, type Services } from "#/internal/bash/shell.ts";

export const bash = <R>(lookup: (name: string) => Command.Run<R> | undefined) => {
  const { compile, isBuiltin } = Interpreter.make(lookup);

  const shell: Command.Command<Services<R>> = {
    name: "bash",
    run: (invocation) =>
      Effect.try(() => {
        const [option, source] = invocation.args;

        if (option !== "-c" || source === undefined) throw new SyntaxError("expected -c SCRIPT");

        return compile(parse(source));
      }).pipe(
        Effect.matchEffect({
          onFailure: (error) => failure(String(error.cause), 2),
          onSuccess: (run) => run(invocation),
        }),
      ),
  };

  return { shell, isBuiltin };
};
