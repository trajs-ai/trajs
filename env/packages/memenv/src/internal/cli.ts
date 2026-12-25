import { Effect } from "effect";

import * as Command from "#/Command.ts";

export const diagnostic = (name: string, message: string, code = 1) =>
  Command.write(`${name}: ${message}\n`, { stream: "stderr" }).pipe(Effect.as(code));

export const options = (args: ReadonlyArray<string>) => {
  let flags = "";
  let index = 0;

  for (const arg of args) {
    if (arg === "-" || !arg.startsWith("-")) break;

    index++;

    if (arg === "--") break;

    flags += arg.slice(1);
  }

  return { flags, operands: args.slice(index) };
};
