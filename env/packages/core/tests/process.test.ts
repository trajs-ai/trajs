import { Effect, Option, Schema } from "effect";
import * as Process from "effect/process";
import { expect, expectTypeOf, test } from "vite-plus/test";

import {
  ChildProcess,
  ChildProcessSpawner,
  ProcessEnv,
  ExitStatus,
  CommandEnv,
  ShellEnv,
} from "#/index.ts";

const command = { program: "echo", args: ["a b", "", "$HOME"] };
const first = Uint8Array.of(0, 255);
const second = Uint8Array.of(1, 2);
const reported = ExitStatus.cases.ReportedCode.make({ code: 7 });
const result = { stdout: first, stderr: second, exit: reported };

test("the package re-exports Effect's command builder and spawner unchanged", () => {
  expect(ChildProcess.make).toBe(Process.ChildProcess.make);
  expect(ChildProcessSpawner.ChildProcessSpawner).toBe(
    Process.ChildProcessSpawner.ChildProcessSpawner,
  );
});

test("run requires only CommandEnv and preserves a reported nonzero code", async () => {
  const run = CommandEnv.run(command);

  expectTypeOf<Effect.Services<typeof run>>().toEqualTypeOf<CommandEnv.CommandEnv>();

  const program = Effect.gen(function* () {
    expect(yield* Effect.serviceOption(ProcessEnv.ProcessEnv)).toEqual(Option.none());
    expect(yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner)).toEqual(
      Option.none(),
    );

    return yield* run;
  });

  const value = await program.pipe(
    Effect.provideService(CommandEnv.CommandEnv, { run: () => Effect.succeed(result) }),
    Effect.runPromise,
  );

  expect(value).toEqual(result);
});

test("a text shell receives the script verbatim", async () => {
  const script = 'echo "$HOME"';

  const value = await ShellEnv.run({ script }).pipe(
    Effect.provideService(ShellEnv.ShellEnv, {
      run: (request) => Effect.succeed({ stdout: request.script, stderr: "", exit: reported }),
    }),
    Effect.runPromise,
  );

  expect(value).toEqual({ stdout: script, stderr: "", exit: reported });
});

test.each([
  ExitStatus.cases.Exited.make({ code: ChildProcessSpawner.ExitCode(7) }),
  ExitStatus.cases.Signaled.make({ signal: "SIGINT" }),
  reported,
  ExitStatus.cases.Cancelled.make({}),
  ExitStatus.cases.Unknown.make({ status: "unrecognized" }),
])("the run result codec preserves $_tag and binary output", (exit) => {
  const codec = Schema.toCodecJson(CommandEnv.Result);
  const value = { ...result, exit };

  expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)(value))).toEqual(value);
});
