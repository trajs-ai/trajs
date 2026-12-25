import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import type { ParsedScript } from "unbash";

import * as Command from "#/Command.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";

const parse = (_invocation: Command.Invocation): Effect.Effect<ParsedScript> =>
  Effect.die("bash parsing not implemented");

export const bash = Command.make("bash", {
  dependencies: [FileSystemEnv.FileSystem, ProcessEnv.Process],
  run: (invocation) => parse(invocation).pipe(Effect.flatMap(Interpreter.make(invocation).execute)),
});
