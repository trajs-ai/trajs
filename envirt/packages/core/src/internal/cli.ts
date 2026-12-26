import { Effect } from "effect";

import * as Command from "#/Command.ts";

export const diagnostic = (name: string, message: string, code = 1) =>
  Command.write(`${name}: ${message}\n`, { stream: "stderr" }).pipe(Effect.as(code));
