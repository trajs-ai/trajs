import { Effect } from "effect";

import * as Command from "#/Command.ts";

export const diagnostic = (name: string, message: string, code = 1) =>
  Command.write(`${name}: ${message}\n`, { stream: "stderr" }).pipe(Effect.as(code));

export const options = (args: ReadonlyArray<string>, parameters = "") => {
  let flags = "";
  let index = 0;
  const values = new Map<string, string>();

  while (index < args.length) {
    const arg = args[index];

    if (arg === "-" || !arg.startsWith("-")) break;

    index++;

    if (arg === "--") break;

    for (let i = 1; i < arg.length; i++) {
      const flag = arg[i];

      flags += flag;

      if (!parameters.includes(flag)) continue;

      const value = arg.slice(i + 1) || args[index++];

      if (value === undefined) return { flags, values, operands: [], missing: flag };

      values.set(flag, value);
      break;
    }
  }

  return { flags, values, operands: args.slice(index) };
};
