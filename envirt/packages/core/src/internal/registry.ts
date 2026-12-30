import { ProcessError } from "@trajs/env";
import { Effect } from "effect";

import type { Command } from "#/Command.ts";

export type Registry = ReadonlyMap<string, Command["run"]>;

export const make = Effect.fnUntraced(function* <R>(commands: ReadonlyArray<Command<R>>) {
  const registry = new Map<string, Command["run"]>();
  const context = yield* Effect.context<R>();

  for (const command of commands) {
    if (!/^\w[\w.+-]*$/.test(command.name)) {
      return yield* ProcessError.failed(command.name, "Invalid virtual command name");
    }

    if (registry.has(command.name)) {
      return yield* ProcessError.failed(command.name, "Duplicate virtual command");
    }

    registry.set(command.name, (invocation) =>
      command.run(invocation).pipe(Effect.provideContext(context)),
    );
  }

  return registry;
});
