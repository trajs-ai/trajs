import { Effect, type Scope, type Stdio } from "effect";

import type * as Command from "#/Command.ts";
import { standard } from "#/internal/commands/standard.ts";
import type { Storage } from "#/internal/storage.ts";
import type { Env } from "#/Memenv.ts";

export type Dependencies<R> = Exclude<R, Env | Stdio.Stdio | Scope.Scope>;

export type Registry<R> = ReadonlyMap<string, Command.Run<R | Env | Storage>>;

export const registry = <R>(
  commands: ReadonlyArray<Command.Command<R>>,
): Effect.Effect<Registry<R>, string> =>
  Effect.gen(function* () {
    const runs = new Map<string, Command.Run<R | Env | Storage>>();

    for (const { name, run } of [...standard, ...commands]) {
      if (name.length === 0) return yield* Effect.fail("Empty command name");

      if (runs.has(name)) return yield* Effect.fail(`Duplicate command: ${name}`);

      runs.set(name, run);
    }

    return runs;
  });
