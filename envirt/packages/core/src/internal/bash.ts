import type { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Effect, type Scope, type Stdio } from "effect";
import { parse } from "unbash";

import type * as Command from "#/Command.ts";
import { EnvirtError } from "#/EnvirtError.ts";
import * as Coreutils from "#/internal/bash/coreutils.ts";
import * as Interpreter from "#/internal/bash/interpreter.ts";
import { failure, type Services } from "#/internal/bash/shell.ts";
import { withWriter } from "#/internal/pipe.ts";
import * as Process from "#/internal/process.ts";

type Provided = ProcessEnv.ProcessEnv | Stdio.Stdio | Scope.Scope;

export const make = <R>(commands: ReadonlyArray<Command.Command<R>>) =>
  Effect.gen(function* () {
    const runs = new Map<string, Command.Run<Services>>();
    const { compile, isBuiltin } = Interpreter.make((name) => runs.get(name));

    const shell: Command.Run<Services> = (invocation) =>
      Effect.try(() => {
        const [option, source] = invocation.args;

        if (option !== "-c" || source === undefined) throw new SyntaxError("expected -c SCRIPT");

        return compile(parse(source));
      }).pipe(
        Effect.matchEffect({
          onFailure: (error) => failure(String(error.cause), 2),
          onSuccess: (run) => run(invocation),
        }),
      );

    runs.set("bash", shell);
    runs.set("sh", shell);
    runs.set("ls", (invocation) => Coreutils.ls(invocation).pipe(withWriter));
    runs.set("cat", (invocation) => Coreutils.cat(invocation).pipe(withWriter));
    runs.set("mkdir", (invocation) => Coreutils.mkdir(invocation).pipe(withWriter));
    runs.set("rm", (invocation) => Coreutils.rm(invocation).pipe(withWriter));
    runs.set("mv", (invocation) => Coreutils.mv(invocation).pipe(withWriter));
    runs.set("cp", (invocation) => Coreutils.cp(invocation).pipe(withWriter));

    const services = yield* Effect.context<
      Exclude<R, Provided> | FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv
    >();

    for (const { name, run } of commands) {
      if (!name || name.includes("\0")) return yield* EnvirtError.invalidCommand(name);

      if (isBuiltin(name) || runs.get(name) === shell)
        return yield* EnvirtError.reservedCommand(name);

      if (runs.has(name)) return yield* EnvirtError.duplicateCommand(name);

      runs.set(name, (invocation) =>
        Effect.gen(function* () {
          const context = yield* Effect.context<Provided>();

          return yield* run(invocation).pipe(
            Effect.provideContext(context),
            Effect.setContext(services),
          );
        }).pipe(withWriter),
      );
    }

    return Process.make(runs, services, yield* Effect.scope);
  });
