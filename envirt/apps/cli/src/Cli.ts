import { createInterface } from "node:readline/promises";

import type { FileSystemError, ProcessEnv } from "@trajs/env";
import { Bash, Command as EnvirtCommand, type EnvirtError } from "@trajs/envirt";
import { NodeBash } from "@trajs/envirt-platform-node";
import { Deferred, Effect, Predicate, type Stdio, Stream } from "effect";
import { Command } from "effect/cli";
import type { PlatformError } from "effect/PlatformError";

const shell = NodeBash.layer({ commands: EnvirtCommand.coreutils });

const run = Effect.fnUntraced(function* (session: Bash.Session, line: string) {
  const handle = yield* session.spawn(line);

  const [exit] = yield* Effect.all(
    [
      handle.exit,
      EnvirtCommand.write(handle.stdout),
      EnvirtCommand.write(handle.stderr, { stream: "stderr" }),
      Stream.run(Stream.empty, handle.stdin),
    ],
    { concurrency: "unbounded" },
  );

  return Predicate.isTagged(exit, "Exited") ? exit.code : 130;
}, Effect.scoped);

const repl = Effect.gen(function* () {
  const session = yield* Bash.openSession();
  const interactive = !!(process.stdin.isTTY && process.stdout.isTTY);

  const terminal = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: interactive,
        prompt: "envirt> ",
      }),
    ),
    (terminal) => Effect.sync(() => terminal.close()),
  );

  let interrupt: Deferred.Deferred<number> | undefined;

  if (interactive) {
    terminal.on("SIGINT", () => {
      if (terminal.line) {
        terminal.write(null, { ctrl: true, name: "e" });
        terminal.write(null, { ctrl: true, name: "u" });
      }

      process.stdout.write("^C\n");

      if (interrupt) Deferred.doneUnsafe(interrupt, Effect.succeed(130));
      else terminal.prompt();
    });

    terminal.prompt();
  }

  const submit = Effect.fnUntraced(function* (line: string) {
    if (line.trim()) {
      if (interactive) interrupt = yield* Deferred.make<number>();

      const task = run(session, line);

      process.exitCode = yield* interrupt
        ? task.pipe(Effect.raceFirst(Deferred.await(interrupt)))
        : task;
      interrupt = undefined;

      // Check for a closed shell before waiting for more input, preserving $?.
      if (!process.stdin.readableEnded) yield* session.run("");
    }

    if (interactive) terminal.prompt(true);
  });

  yield* Stream.fromAsyncIterable(terminal, String).pipe(
    Stream.runForEach(submit),
    Effect.andThen(interactive ? EnvirtCommand.write("\n") : Effect.void),
    Effect.catchReason("EnvirtError", "EnvirtProcessFailed", ({ cause }) =>
      Predicate.isTagged(cause.reason, "ProcessUnavailable") ? Effect.void : Effect.fail(cause),
    ),
  );
});

export const command: Command.Command<
  "envirt",
  {},
  {},
  string | FileSystemError | PlatformError | EnvirtError | ProcessEnv.ProcessError,
  Stdio.Stdio
> = Command.make("envirt", {}, () => repl.pipe(Effect.scoped, Effect.provide(shell)));
