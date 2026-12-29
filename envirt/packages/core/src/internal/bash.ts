import {
  type FileHandleEnv,
  FileSystemEnv,
  ProcessEnv,
  ProcessError,
  CommandEnv,
} from "@trajs/env";
import { Context, Effect, type Scope, type Stdio } from "effect";

import type * as Bash from "#/Bash.ts";
import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import { builtins } from "#/internal/bash/builtins.ts";
import { coreutils } from "#/internal/bash/coreutils.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import * as Session from "#/internal/bash/session.ts";
import { failure, make as makeShell } from "#/internal/bash/shell.ts";
import * as Git from "#/internal/git.ts";
import { withWriter } from "#/internal/pipe.ts";
import * as Process from "#/internal/process.ts";

type Provided = ProcessEnv.ProcessEnv | CommandEnv.CommandEnv | Stdio.Stdio | Scope.Scope;

export const make = <R>(
  Sessions: typeof Bash.Sessions,
  commands: ReadonlyArray<Command.Command<R>>,
) =>
  Effect.gen(function* () {
    const runs = new Map<string, Command.Run<Process.Services>>();
    const evaluate = Interpreter.make(runs);

    const shell: Command.Run<Process.Services> = Effect.fnUntraced(function* (invocation) {
      const [option, source, name, ...args] = invocation.args;

      if (option !== "-c" || source === undefined)
        return yield* failure("SyntaxError: expected -c SCRIPT", 2);

      return yield* evaluate(makeShell(invocation, name, args), source);
    });

    runs.set("bash", shell);
    runs.set("sh", shell);

    const dependencies = yield* Effect.context<
      | Exclude<R, Provided | Bash.Sessions>
      | FileSystemEnv.FileSystemEnv
      | FileHandleEnv.FileHandleEnv
    >();

    const scope = yield* Effect.scope;
    const { process, runner, start } = Process.make(runs, dependencies, scope);
    const sessions = Session.make(scope, start, evaluate);

    const register = (name: string, run: Command.Run<Process.Services>) =>
      runs.set(name, (invocation) => run(invocation).pipe(withWriter));

    for (const [name, run] of Object.entries(coreutils)) register(name, run);

    register("git", Git.run);

    for (const { name, run } of commands) {
      if (!name || name.includes("\0")) return yield* EnvirtError.invalidCommand(name);

      if (builtins.has(name) || name === "bash" || name === "sh")
        return yield* EnvirtError.reservedCommand(name);

      if (runs.has(name)) return yield* EnvirtError.duplicateCommand(name);

      register(name, (invocation) =>
        Effect.contextWith((local: Context.Context<Provided>) =>
          run(invocation).pipe(
            Effect.provideContext(Context.add(local, Sessions, sessions)),
            Effect.setContext(dependencies),
          ),
        ),
      );
    }

    const fs = yield* FileSystemEnv.FileSystemEnv;

    for (const path of ["/tmp", "/var/tmp"]) {
      yield* fs
        .makeDirectory(path, { recursive: true })
        .pipe(
          Effect.mapError((cause) => EnvirtError.processFailed(ProcessError.failed("bash", cause))),
        );
    }

    return Context.make(ProcessEnv.ProcessEnv, process).pipe(
      Context.add(CommandEnv.CommandEnv, runner),
      Context.add(Sessions, sessions),
    );
  });
