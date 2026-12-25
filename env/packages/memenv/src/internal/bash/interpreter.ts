import type { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect } from "effect";
import type { ParsedScript, Pipeline, Redirection, Word } from "unbash";

import type * as Command from "#/Command.ts";

type Execution = ReturnType<Command.Run<FileSystemEnv.FileSystem | ProcessEnv.Process>>;

interface Interpreter {
  readonly execute: (script: ParsedScript) => Execution;
  readonly expand: (
    word: Word,
  ) => Effect.Effect<ReadonlyArray<string>, Effect.Error<Execution>, Effect.Services<Execution>>;
  readonly redirect: (redirects: ReadonlyArray<Redirection>, command: Execution) => Execution;
  readonly pipeline: (pipeline: Pipeline) => Execution;
}

export const make = (_invocation: Command.Invocation): Interpreter => ({
  execute: () => Effect.die("bash execution not implemented"),
  expand: () => Effect.die("bash expansion not implemented"),
  redirect: () => Effect.die("bash redirection not implemented"),
  pipeline: () => Effect.die("bash pipeline not implemented"),
});
