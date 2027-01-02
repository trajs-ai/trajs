import { fileURLToPath } from "node:url";

import { CommandEnv, ProcessEnv, ProcessError, PtyEnv, ShellEnv } from "@trajs/env";
import type { RemoteChildProcessSpawner } from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteEnv from "@trajs/env/remote/RemoteEnv";
import { Effect, Layer, Option, type Scope, Stream } from "effect";
import { expect, test, vi } from "vite-plus/test";

import { input, text } from "./fixtures.ts";
import { cwd, daemon, processes, terminals } from "./red.ts";

const red = test.extend<{ $file: { origin: string } }>({
  origin: [
    // oxlint-disable-next-line no-empty-pattern -- Vitest reads fixture dependencies from this pattern.
    async ({}, use) =>
      daemon.pipe(
        Effect.flatMap((origin) => Effect.promise(() => use(origin))),
        Effect.scoped,
        Effect.runPromise,
      ),
    { scope: "file" },
  ],
});

const provide = <A>(origin: string, layer: Layer.Layer<A, never, RemoteChildProcessSpawner>) =>
  Effect.provide(layer.pipe(Layer.provide(processes(origin))));

const run =
  (signal: AbortSignal) =>
  <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
    Effect.runPromise(Effect.scoped(effect), { signal });

const reply = <E, E2>(
  output: Stream.Stream<Uint8Array, E>,
  prompt: string,
  respond: Effect.Effect<void, E2>,
) =>
  output.pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.mapEffect(
      Effect.fnUntraced(function* (line, index) {
        if (index === 0) {
          expect(line).toBe(prompt);
          yield* respond;
        }

        return line;
      }),
    ),
    Stream.intersperse("\n"),
    Stream.mkString,
  );

red(
  "ProcessEnv streams a prompt before stdin and delivers EOF and separate stderr",
  ({ origin, signal }) =>
    Effect.gen(function* () {
      const host = yield* ProcessEnv.ProcessEnv;

      const child = yield* host.spawn({
        program: "sh",
        args: ["-c", 'echo ready; cat; printf "%s" "$TRAJS_ORIGIN" >&2; exit 9'],
      });

      const [stdout, stderr, exit] = yield* Effect.all(
        [
          reply(child.stdout, "ready", input("hello").pipe(Stream.run(child.stdin))),
          text(child.stderr),
          child.exit,
        ],
        { concurrency: "unbounded" },
      );

      expect(stdout).toBe("ready\nhello");
      expect(stderr).toBe("daemon");
      expect(exit).toEqual({ _tag: "Exited", code: 9 });
      yield* child.cancel;
    }).pipe(provide(origin, RemoteEnv.processLayer), run(signal)),
);

red(
  "ProcessEnv cancellation leaves the signal observable and sibling sessions usable",
  ({ origin, signal }) =>
    Effect.gen(function* () {
      const host = yield* ProcessEnv.ProcessEnv;
      const first = yield* host.spawn({ program: "cat" });
      const second = yield* host.spawn({ program: "cat" });

      yield* first.cancel;
      yield* first.cancel;
      expect(yield* first.exit).toEqual({ _tag: "Signaled", signal: "SIGTERM" });

      yield* input("second").pipe(Stream.run(second.stdin));
      expect(yield* text(second.stdout)).toBe("second");
      expect(yield* second.exit).toEqual({ _tag: "Exited", code: 0 });
    }).pipe(provide(origin, RemoteEnv.processLayer), run(signal)),
);

red("ProcessEnv releases a running child when its scope ends", async ({ origin, signal }) => {
  const pid = await Effect.gen(function* () {
    const host = yield* ProcessEnv.ProcessEnv;
    const child = yield* host.spawn({ program: "sh", args: ["-c", "echo $$; exec sleep 30"] });
    const line = yield* child.stdout.pipe(Stream.decodeText, Stream.splitLines, Stream.runHead);
    const pid = Number(Option.getOrThrow(line));

    expect(pid).toBeGreaterThan(0);
    expect(process.kill(pid, 0)).toBe(true);

    return pid;
  }).pipe(provide(origin, RemoteEnv.processLayer), run(signal));

  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(/ESRCH/));
});

red(
  "CommandEnv closes stdin and preserves literal arguments, binary output and nonzero exit",
  ({ origin, signal }) =>
    Effect.gen(function* () {
      const result = yield* CommandEnv.run({
        program: "sh",
        args: [
          "-c",
          'cat; printf "%s|%s" "$1" "$2"; printf "\\000\\377" >&2; exit 17',
          "--",
          "$HOME a",
          "",
        ],
      });

      expect(result.stdout).toEqual(new TextEncoder().encode("$HOME a|"));
      expect(result.stderr).toEqual(Uint8Array.of(0, 255));
      expect(result.exit).toEqual({ _tag: "Exited", code: 17 });
    }).pipe(provide(origin, RemoteEnv.commandLayer), run(signal)),
);

red("ShellEnv evaluates scripts on red and decodes both streams as UTF-8", ({ origin, signal }) =>
  Effect.gen(function* () {
    const result = yield* ShellEnv.run({
      script: 'printf "你好 %s" "$TRAJS_ORIGIN"; printf "警告" >&2; exit 5',
    });

    expect(result).toEqual({
      stdout: "你好 daemon",
      stderr: "警告",
      exit: { _tag: "Exited", code: 5 },
    });
  }).pipe(provide(origin, RemoteEnv.shellLayer()), run(signal)),
);

red(
  "ShellEnv honors the interpreter, arguments, remote cwd and environment overrides",
  ({ origin, signal }) =>
    Effect.gen(function* () {
      const result = yield* ShellEnv.run({
        script:
          "process.stdout.write(JSON.stringify([process.cwd(), process.env.TRAJS_ORIGIN, process.env.TRAJS_OVERRIDE]))",
      });

      expect(result.stdout).toBe(
        JSON.stringify([fileURLToPath(new URL("src", cwd)), "daemon", "custom"]),
      );
      expect(result.exit).toEqual({ _tag: "Exited", code: 0 });
    }).pipe(
      provide(
        origin,
        RemoteEnv.shellLayer({
          program: process.execPath,
          args: ["-e"],
          directory: "src",
          environment: { TRAJS_OVERRIDE: "custom" },
        }),
      ),
      run(signal),
    ),
);

red.for([
  ["./missing-program", "ProcessNotFound"],
  ["./package.json", "ProcessPermissionDenied"],
  ["./package.json/bin", "ProcessFailed"],
])("CommandEnv maps spawn errors for %j to %s", ([program, tag], { origin, signal }) =>
  Effect.gen(function* () {
    const error = yield* CommandEnv.run({ program }).pipe(Effect.flip);

    expect(error).toBeInstanceOf(ProcessError);
    expect(error.reason).toMatchObject({ _tag: tag, program });
  }).pipe(provide(origin, RemoteEnv.commandLayer), run(signal)),
);

red(
  "CommandEnv preserves the failed connection outcome when red rejects the upgrade",
  ({ origin, signal }) =>
    Effect.gen(function* () {
      const error = yield* CommandEnv.run({ program: "cat" }).pipe(Effect.flip);

      expect(error.reason).toMatchObject({
        _tag: "ProcessUnavailable",
        program: "cat",
        cause: { reason: { _tag: "RemoteChildProcessUnavailable", outcome: "NotSent" } },
      });
    }).pipe(provide(origin + "/missing", RemoteEnv.commandLayer), run(signal)),
);

red("PtyEnv resizes a live terminal and combines both output descriptors", ({ origin, signal }) =>
  Effect.gen(function* () {
    const pty = yield* PtyEnv.PtyEnv;

    const session = yield* pty.open({
      program: "sh",
      args: [
        "-c",
        'stty -echo; stty size; read word; stty size; printf "%s" "$word"; printf ":err" >&2; exit 8',
      ],
      size: { columns: 80, rows: 24 },
    });

    const output = yield* reply(
      session.output,
      "24 80",
      Effect.gen(function* () {
        const error = yield* session.resize({ columns: 0, rows: 33 }).pipe(Effect.flip);

        expect(error).toBeInstanceOf(PtyEnv.PtyError);
        yield* session.resize({ columns: 110, rows: 33 });
        yield* input("hello\n").pipe(Stream.run(session.input));
      }),
    );

    expect(output).toBe("24 80\n33 110\nhello:err");
    expect(yield* session.exit).toEqual({ _tag: "Exited", code: 8 });
  }).pipe(Effect.provide(RemoteEnv.ptyLayer.pipe(Layer.provide(terminals(origin)))), run(signal)),
);
