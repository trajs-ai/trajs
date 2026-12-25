import { Effect, type Scope, type Stdio } from "effect";

import type * as Command from "#/Command.ts";
import { bash } from "#/internal/commands/bash.ts";
import { standard } from "#/internal/commands/standard.ts";
import { withWriter } from "#/internal/pipe.ts";
import type { Storage } from "#/internal/storage.ts";
import type { Env } from "#/Memenv.ts";

export type Dependencies<R> = Exclude<R, Env | Stdio.Stdio | Scope.Scope>;

export type Registry<R> = ReadonlyMap<string, Command.Run<R | Env | Storage>>;

export const registry = <R>(
  commands: ReadonlyArray<Command.Command<R>>,
): Effect.Effect<Registry<R>, string> =>
  Effect.gen(function* () {
    const runs = new Map<string, Command.Run<R | Env | Storage>>();

    const { shell, isBuiltin } = bash<R | Env | Storage>((name) => runs.get(name));

    const registered = commands.map(({ name, run }) => ({
      name,
      run: (invocation: Command.Invocation) => withWriter(run(invocation)),
    }));

    for (const { name, run } of [shell, { ...shell, name: "sh" }, ...standard, ...registered]) {
      if (name.length === 0) return yield* Effect.fail("Empty command name");

      if (isBuiltin(name) || runs.has(name))
        return yield* Effect.fail(`Duplicate command: ${name}`);

      runs.set(name, run);
    }

    return runs;
  });
