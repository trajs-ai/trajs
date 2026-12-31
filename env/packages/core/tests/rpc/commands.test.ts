import { CommandEnv, ShellEnv } from "@trajs/env";
import { RemoteEnv } from "@trajs/env/remote";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { observe, useDaemon } from "./fixtures.ts";

const origin = useDaemon();

test("run preserves literal argv, the environment, binary output and the exit code", () =>
  Effect.gen(function* () {
    const result = yield* CommandEnv.run({
      program: "sh",
      args: [
        "-c",
        'printf "%s|%s|%s" "$1" "$2" "$LABEL"; printf "\\000\\377" >&2; exit 17',
        "--",
        "a b",
        "$HOME",
      ],
      environment: { LABEL: "remote" },
    });

    expect(result.stdout).toEqual(new TextEncoder().encode("a b|$HOME|remote"));
    expect(result.stderr).toEqual(Uint8Array.of(0, 255));
    expect(result.exit).toMatchObject({ code: 17 });
  }).pipe(Effect.provide(RemoteEnv.layer(origin())), Effect.runPromise));

test("a shell script returns separate text streams and its own status", () =>
  Effect.gen(function* () {
    const result = yield* ShellEnv.run({
      script: 'name="世界"\nprintf "hello %s\\n" "$name"\nprintf "warning\\n" >&2\nexit 23',
    });

    expect(result.stdout).toBe("hello 世界\n");
    expect(result.stderr).toBe("warning\n");
    expect(result.exit).toMatchObject({ code: 23 });
  }).pipe(Effect.provide(RemoteEnv.layer(origin())), Effect.runPromise));

test("simultaneous command and shell calls share one control connection without data sockets", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());

    const [command, shell] = yield* Effect.all(
      [
        CommandEnv.run({ program: "printf", args: ["binary"] }),
        ShellEnv.run({ script: "printf text" }),
      ],
      { concurrency: "unbounded" },
    ).pipe(Effect.provide(RemoteEnv.layer(url)));

    expect(command.stdout).toEqual(new TextEncoder().encode("binary"));
    expect(shell.stdout).toBe("text");
    expect(connections.map(({ path }) => path)).toEqual(["/"]);
  }).pipe(Effect.scoped, Effect.runPromise));
