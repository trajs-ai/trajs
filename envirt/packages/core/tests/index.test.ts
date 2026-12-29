import { ProcessEnv, ProcessError, type Command as ProcessCommand, CommandEnv } from "@trajs/env";
import { Context, Effect, Layer, Schema } from "effect";
import { expect, test } from "vite-plus/test";

import { Bash, Command, EnvirtError } from "#/index.ts";

import { memory } from "./sandbox.ts";

const command = (name: string) => Command.make(name, { run: () => Effect.succeed(0) });

test.each([
  ["EnvirtInvalidCommand", [""]],
  ["EnvirtDuplicateCommand", ["custom", "custom"]],
  ["EnvirtReservedCommand", ["bash"]],
  ["EnvirtReservedCommand", ["sh"]],
  ["EnvirtReservedCommand", ["cd"]],
  ["EnvirtReservedCommand", ["printf"]],
] as const)("registration rejects %s for %j", async (tag, names) => {
  const layer = Bash.layer({ commands: names.map(command) }).pipe(Layer.provide(memory));
  const error = await Layer.build(layer).pipe(Effect.scoped, Effect.flip, Effect.runPromise);

  expect(error).toBeInstanceOf(EnvirtError);
  expect(error.reason).toEqual({ _tag: tag, name: names[0] });
  expect(error.message).toMatch(names[0] || /empty/i);

  const encoded = Schema.encodeSync(EnvirtError)(error);

  expect(Schema.decodeSync(EnvirtError)(encoded).reason).toEqual(error.reason);
});

test("independent layers can register the same name", async () => {
  const first = Bash.layer({ commands: [command("custom")] });
  const second = Bash.layer({ commands: [command("custom")] });

  await Effect.gen(function* () {
    const a = yield* Layer.build(first);
    const b = yield* Layer.build(second);

    expect(Context.get(a, ProcessEnv.ProcessEnv)).not.toBe(Context.get(b, ProcessEnv.ProcessEnv));
  }).pipe(Effect.scoped, Effect.provide(memory), Effect.runPromise);
});

test.each([
  [undefined, "bash"],
  ["sh", "sh"],
  ["custom-shell", "custom-shell"],
] as const)("runShell uses %s and forwards the script verbatim", async (shell, program) => {
  const script = 'echo "$BUILD" | read -r line\n';
  const directory = "/work";
  const environment = { BUILD: "a b" };
  const calls: Array<ProcessCommand> = [];

  const runner: CommandEnv.CommandEnv = {
    run: (command) => {
      calls.push(command);

      return Effect.fail(ProcessError.notFound(command.program));
    },
  };

  const error = await Bash.runShell(script, { shell, directory, environment }).pipe(
    Effect.provideService(CommandEnv.CommandEnv, runner),
    Effect.flip,
    Effect.runPromise,
  );

  expect(calls).toEqual([{ program, args: ["-c", script], directory, environment }]);
  expect(error).toBeInstanceOf(EnvirtError);
  expect(error.reason).toMatchObject({
    _tag: "EnvirtProcessFailed",
    cause: { _tag: "ProcessError", reason: { _tag: "ProcessNotFound", program } },
  });
});
