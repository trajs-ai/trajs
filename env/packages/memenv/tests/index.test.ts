import { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, Layer, type Scope } from "effect";
import { expect, expectTypeOf, test } from "vite-plus/test";

import { Command, Memenv } from "#/index.ts";

test("create requires a scope and yields exactly the three sandbox services", async () => {
  expectTypeOf<Memenv.Env>().toEqualTypeOf<
    FileSystemEnv.FileSystemEnv | ObjectStorageEnv.ObjectStorageEnv | ProcessEnv.ProcessEnv
  >();
  expectTypeOf<ReturnType<Memenv.Memenv["create"]>>().toEqualTypeOf<
    Effect.Effect<Context.Context<Memenv.Env>, Memenv.SandboxError, Scope.Scope>
  >();

  const layer = Memenv.layer();

  expectTypeOf(layer).toEqualTypeOf<Layer.Layer<Memenv.Memenv, Memenv.ConfigurationError>>();

  await Effect.gen(function* () {
    const memenv = yield* Memenv.Memenv;
    const env = yield* memenv.create();

    expect(Context.get(env, FileSystemEnv.FileSystemEnv).read).toBeTypeOf("function");
    expect(Context.get(env, ObjectStorageEnv.ObjectStorageEnv).get).toBeTypeOf("function");
    expect(Context.get(env, ProcessEnv.ProcessEnv).spawn).toBeTypeOf("function");
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("each evaluation of create allocates independent services", async () => {
  await Effect.gen(function* () {
    const memenv = yield* Memenv.Memenv;
    const create = memenv.create();
    const a = yield* create;
    const b = yield* create;

    expect(a).not.toBe(b);
    expect(Context.get(a, FileSystemEnv.FileSystemEnv)).not.toBe(
      Context.get(b, FileSystemEnv.FileSystemEnv),
    );
    expect(Context.get(a, ObjectStorageEnv.ObjectStorageEnv)).not.toBe(
      Context.get(b, ObjectStorageEnv.ObjectStorageEnv),
    );
    expect(Context.get(a, ProcessEnv.ProcessEnv)).not.toBe(Context.get(b, ProcessEnv.ProcessEnv));
  }).pipe(Effect.scoped, Effect.provide(Memenv.layer({ commands: [] })), Effect.runPromise);
});

const command = (name: string) => Command.make(name, { run: () => Effect.succeed(0) });

test.each([
  ["empty name", [""]],
  ["duplicate registration", ["custom", "custom"]],
  ["interpreter", ["bash"]],
  ["shell alias", ["sh"]],
  ["standard command", ["cat"]],
  ["SQL-backed command", ["grep"]],
] as const)("registration rejects %s before creating a sandbox", async (_, names) => {
  const layer = Memenv.layer({ commands: names.map(command) });
  const error = await Layer.build(layer).pipe(Effect.scoped, Effect.flip, Effect.runPromise);

  expect(error).toBeInstanceOf(Memenv.ConfigurationError);
  expect(error._tag).toBe("ConfigurationError");
  expect(error.message).toMatch(names[0] || /empty/i);
});

test("independent layers can register the same name", async () => {
  const first = Memenv.layer({ commands: [command("custom")] });
  const second = Memenv.layer({ commands: [command("custom")] });

  await Effect.gen(function* () {
    const a = yield* Layer.build(first);
    const b = yield* Layer.build(second);

    expect(Context.get(a, Memenv.Memenv)).not.toBe(Context.get(b, Memenv.Memenv));
  }).pipe(Effect.scoped, Effect.runPromise);
});

test.each([
  [undefined, "bash"],
  ["sh", "sh"],
  ["custom-shell", "custom-shell"],
] as const)("runShell uses %s and forwards the script verbatim", async (shell, program) => {
  const script = "echo \"$BUILD\" | grep 'a b'\n";
  const directory = "/work";
  const environment = { BUILD: "a b" };
  const calls: Array<ProcessEnv.Command> = [];

  const process: ProcessEnv.ProcessEnv = {
    spawn: (command) => {
      calls.push(command);

      return Effect.fail(ProcessEnv.ProcessError.notFound(command.program));
    },
  };

  const error = await Memenv.runShell(script, { shell, directory, environment }).pipe(
    Effect.provideService(ProcessEnv.ProcessEnv, process),
    Effect.flip,
    Effect.runPromise,
  );

  expect(calls).toEqual([{ program, args: ["-c", script], directory, environment }]);
  expect(error.reason).toMatchObject({ _tag: "ProcessNotFound", program });
});
