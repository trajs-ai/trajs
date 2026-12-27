import { type FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, type Scope, type Stdio } from "effect";

import type * as Bash from "#/Bash.ts";
import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import * as Coreutils from "#/internal/bash/coreutils.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import * as Session from "#/internal/bash/session.ts";
import { failure, make as makeShell, type Services } from "#/internal/bash/shell.ts";
import * as Git from "#/internal/git.ts";
import { withWriter } from "#/internal/pipe.ts";
import * as Process from "#/internal/process.ts";

type Provided = ProcessEnv.ProcessEnv | Stdio.Stdio | Scope.Scope;

export const make = <R>(
  Sessions: typeof Bash.Sessions,
  commands: ReadonlyArray<Command.Command<R>>,
) =>
  Effect.gen(function* () {
    const runs = new Map<string, Command.Run<Services>>();
    const { evaluate, isBuiltin } = Interpreter.make((name) => runs.get(name));

    const shell: Command.Run<Services> = Effect.fnUntraced(function* (invocation) {
      const [option, source, name, ...args] = invocation.args;

      if (option !== "-c" || source === undefined)
        return yield* failure("SyntaxError: expected -c SCRIPT", 2);

      return yield* evaluate(makeShell(invocation, name, args), source);
    });

    runs.set("bash", shell);
    runs.set("sh", shell);
    runs.set("ls", (invocation) => Coreutils.ls(invocation).pipe(withWriter));
    runs.set("cat", (invocation) => Coreutils.cat(invocation).pipe(withWriter));
    runs.set("mkdir", (invocation) => Coreutils.mkdir(invocation).pipe(withWriter));
    runs.set("mktemp", (invocation) => Coreutils.mktemp(invocation).pipe(withWriter));
    runs.set("rm", (invocation) => Coreutils.rm(invocation).pipe(withWriter));
    runs.set("mv", (invocation) => Coreutils.mv(invocation).pipe(withWriter));
    runs.set("cp", (invocation) => Coreutils.cp(invocation).pipe(withWriter));
    runs.set("git", (invocation) => Git.run(invocation).pipe(withWriter));

    const dependencies = yield* Effect.context<
      | Exclude<R, Provided | Bash.Sessions>
      | FileSystemEnv.FileSystemEnv
      | FileHandleEnv.FileHandleEnv
    >();

    const scope = yield* Effect.scope;
    const { process, start } = Process.make(runs, dependencies, scope);
    const sessions = Session.make(scope, start, evaluate);

    for (const { name, run } of commands) {
      if (!name || name.includes("\0")) return yield* EnvirtError.invalidCommand(name);

      if (isBuiltin(name) || runs.get(name) === shell)
        return yield* EnvirtError.reservedCommand(name);

      if (runs.has(name)) return yield* EnvirtError.duplicateCommand(name);

      runs.set(name, (invocation) =>
        Effect.gen(function* () {
          const context = yield* Effect.context<Provided>();

          return yield* run(invocation).pipe(
            Effect.provideContext(Context.add(context, Sessions, sessions)),
            Effect.setContext(dependencies),
          );
        }).pipe(withWriter),
      );
    }

    const fs = yield* FileSystemEnv.FileSystemEnv;

    for (const path of ["/tmp", "/var/tmp"]) {
      yield* fs
        .makeDirectory(path, { recursive: true })
        .pipe(
          Effect.mapError((cause) =>
            EnvirtError.processFailed(ProcessEnv.ProcessError.failed("bash", cause)),
          ),
        );
    }

    return Context.make(ProcessEnv.ProcessEnv, process).pipe(Context.add(Sessions, sessions));
  });
