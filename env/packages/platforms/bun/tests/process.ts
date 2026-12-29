import assert from "node:assert/strict";

import {
  ChildProcessSpawner,
  CommandEnv,
  ExitStatus,
  ProcessEnv,
  PtyEnv,
  ShellEnv,
} from "@trajs/env";
import { Deferred, Effect, Option, Stream } from "effect";

import * as BunCommandEnv from "#/BunCommandEnv.ts";
import * as BunProcessEnv from "#/BunProcessEnv.ts";
import * as BunPtyEnv from "#/BunPtyEnv.ts";
import * as BunShellEnv from "#/BunShellEnv.ts";

const program = process.execPath;

const exited = (code: number) =>
  ExitStatus.cases.Exited.make({ code: ChildProcessSpawner.ExitCode(code) });

const processes = Effect.gen(function* () {
  assert.deepEqual(
    yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner),
    Option.none(),
  );
  assert.deepEqual(yield* Effect.serviceOption(CommandEnv.CommandEnv), Option.none());
  assert.deepEqual(yield* Effect.serviceOption(ShellEnv.ShellEnv), Option.none());

  const host = yield* ProcessEnv.ProcessEnv;
  const error = yield* host.spawn({ program: "trajs-missing-executable" }).pipe(Effect.flip);

  assert.equal(error.reason._tag, "ProcessNotFound");

  const copy = yield* host.spawn({ program, args: ["-e", "process.stdin.pipe(process.stdout)"] });
  const bytes = Uint8Array.of(0, 255, 127);
  const seen = yield* Deferred.make<void>();

  const next = Deferred.await(seen).pipe(Effect.as(bytes), Stream.fromEffect);
  const input = Stream.make(bytes).pipe(Stream.concat(next));

  const [output, exit] = yield* Effect.all(
    [
      copy.stdout.pipe(
        Stream.tap(() => Deferred.succeed(seen, undefined)),
        Stream.mkUint8Array,
      ),
      copy.exit,
      input.pipe(Stream.run(copy.stdin)),
    ],
    { concurrency: "unbounded" },
  );

  assert.deepEqual(output, Uint8Array.of(...bytes, ...bytes));
  assert.deepEqual(exit, exited(0));

  const handle = yield* host.spawn({
    program,
    args: ["-e", "process.stdin.resume(); process.stdout.write('ready')"],
  });

  yield* handle.stdout.pipe(Stream.runHead);
  yield* handle.cancel;
  const status = yield* handle.exit;
  yield* handle.cancel;

  assert.deepEqual(yield* handle.exit, status);

  if (process.platform !== "win32")
    assert.deepEqual(status, ExitStatus.cases.Signaled.make({ signal: "SIGTERM" }));

  const released = yield* host
    .spawn({ program, args: ["-e", "process.stdin.resume()"] })
    .pipe(Effect.scoped);

  if (process.platform !== "win32")
    assert.deepEqual(yield* released.exit, ExitStatus.cases.Signaled.make({ signal: "SIGKILL" }));
}).pipe(Effect.scoped, Effect.provide(BunProcessEnv.layer));

const command = Effect.gen(function* () {
  assert.deepEqual(yield* Effect.serviceOption(ProcessEnv.ProcessEnv), Option.none());
  assert.deepEqual(
    yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner),
    Option.none(),
  );

  const result = yield* CommandEnv.run({
    program,
    args: [
      "-e",
      "console.log(JSON.stringify([process.argv.slice(1), process.env.TEST_VALUE, process.cwd(), await Bun.stdin.text()])); process.stderr.write('err'); process.exitCode = 7",
      "a b",
      "",
      "$HOME",
    ],
    directory: import.meta.dir,
    environment: { TEST_VALUE: "value" },
  });

  const stdout = new TextDecoder().decode(result.stdout);

  assert.deepEqual(JSON.parse(stdout), [["a b", "", "$HOME"], "value", import.meta.dir, ""]);
  assert.equal(new TextDecoder().decode(result.stderr), "err");
  assert.deepEqual(result.exit, exited(7));
}).pipe(Effect.provide(BunCommandEnv.layer));

const shell = Effect.gen(function* () {
  assert.deepEqual(yield* Effect.serviceOption(ProcessEnv.ProcessEnv), Option.none());

  const result = yield* ShellEnv.run({ script: "echo 你好 | cat; echo err 1>&2; exit 7" });

  assert.equal(result.stdout, "你好\n");
  assert.equal(result.stderr, "err\n");
  assert.deepEqual(result.exit, ExitStatus.cases.ReportedCode.make({ code: 7 }));
}).pipe(Effect.provide(BunShellEnv.layer));

const pty = Effect.gen(function* () {
  const host = yield* PtyEnv.PtyEnv;

  const handle = yield* host.open({
    program: "/bin/sh",
    args: ["-c", "read line; stty size; echo got:$line; exit 3"],
    size: { columns: 80, rows: 24 },
  });

  yield* handle.resize({ columns: 101, rows: 33 });
  yield* Stream.make(new TextEncoder().encode("hello\n")).pipe(Stream.run(handle.input));

  const [output, exit] = yield* Effect.all(
    [handle.output.pipe(Stream.decodeText, Stream.mkString), handle.exit],
    { concurrency: "unbounded" },
  );

  assert.match(output, /33 101/);
  assert.match(output, /got:hello/);
  assert.deepEqual(exit, exited(3));
}).pipe(Effect.scoped, Effect.provide(BunPtyEnv.layer));

switch (Bun.argv[2]) {
  case "process":
    await processes.pipe(Effect.runPromise);
    break;
  case "command":
    await command.pipe(Effect.runPromise);
    break;
  case "shell":
    await shell.pipe(Effect.runPromise);
    break;
  case "pty":
    await pty.pipe(Effect.runPromise);
    break;
  default:
    assert.fail("Unknown Bun test");
}
