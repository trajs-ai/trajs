import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Context, Deferred, Effect, Layer, Scope, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import { Bash, Command } from "#/index.ts";

import { bytes, copy, expectResult, inSandbox, memory, text } from "./sandbox.ts";

const inspect = Command.make("inspect", {
  run: ({ args, directory, environment }) =>
    Effect.gen(function* () {
      const line = JSON.stringify([args, directory, environment.BUILD]);

      yield* Command.write(line);
      yield* Command.write("diagnostic\n", { stream: "stderr" });

      return 17;
    }),
});

const live = Bash.layer({ commands: [copy, inspect] });

test("spawn passes literal arguments, cwd and environment without shell expansion", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const args = ["", "*.txt", "a b", "$BUILD", ">", "a;b"];

      yield* fs.makeDirectory("/work");

      const result = yield* ProcessEnv.run({
        program: "inspect",
        args,
        directory: "/work",
        environment: { BUILD: "42" },
      });

      expectResult(result, JSON.stringify([args, "/work", "42"]), 17, "diagnostic\n");
    }),
    live,
  ));

test("a direct invocation defaults to root, empty arguments and no previous caller variables", () =>
  inSandbox(
    Effect.gen(function* () {
      yield* ProcessEnv.run({ program: "inspect", environment: { BUILD: "42" } });

      expectResult(
        yield* ProcessEnv.run({ program: "inspect" }),
        '[[],"/",null]',
        17,
        "diagnostic\n",
      );
    }),
    live,
  ));

test("unknown executables fail spawn with ProcessNotFound", () =>
  inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;
      const program = "no-such-command";
      const error = yield* process.spawn({ program }).pipe(Effect.flip);

      expect(error).toBeInstanceOf(ProcessEnv.ProcessError);
      expect(error.reason).toMatchObject({ _tag: "ProcessNotFound", program });
    }),
  ));

test("ProcessEnv.run sends EOF when there is no input", async () => {
  expectResult(await inSandbox(ProcessEnv.run({ program: "copy" }), live), "");
});

test("spawn transports arbitrary bytes and closes each stream independently", () =>
  inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;
      const handle = yield* process.spawn({ program: "copy" });
      const input = Uint8Array.from([0, 0xff, 0xe4, 0xb8, 0xad, 10, 0]);

      const result = yield* Effect.all(
        {
          input: Stream.make(input.slice(0, 3), input.slice(3)).pipe(Stream.run(handle.stdin)),
          stdout: handle.stdout.pipe(Stream.mkUint8Array),
          stderr: handle.stderr.pipe(Stream.mkUint8Array),
          exit: handle.exit,
        },
        { concurrency: "unbounded" },
      );

      expect(result.stdout).toEqual(input);
      expect(result.stderr).toHaveLength(0);
      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(yield* handle.exit).toEqual(result.exit);
    }),
    live,
  ));

test("stdout is readable before the producer exits", async () => {
  const release = Deferred.makeUnsafe<void>();

  const wait = Command.make("wait-for-reader", {
    run: () =>
      Effect.gen(function* () {
        yield* Command.write("ready\n");
        yield* Deferred.await(release);

        return 0;
      }),
  });

  await inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;
      const handle = yield* process.spawn({ program: wait.name });

      const result = yield* Effect.all(
        {
          output: handle.stdout.pipe(
            Stream.tap(() => Deferred.succeed(release, undefined)),
            Stream.mkUint8Array,
          ),
          exit: handle.exit,
        },
        { concurrency: "unbounded" },
      );

      expect(text(result.output)).toBe("ready\n");
      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
    }),
    Bash.layer({ commands: [wait] }),
  );
});

const blocking = () => {
  const started = Deferred.makeUnsafe<void>();
  const stopped = Deferred.makeUnsafe<void>();

  const command = Command.make("block", {
    run: () =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Deferred.succeed(stopped, undefined));
        yield* Deferred.succeed(started, undefined);

        return yield* Effect.never;
      }),
  });

  return { started, stopped, layer: Bash.layer({ commands: [command] }) };
};

test.each([undefined, "SIGKILL"] as const)(
  "kill(%s) interrupts the command and reports its signal",
  async (signal) => {
    const { started, stopped, layer } = blocking();

    await inSandbox(
      Effect.gen(function* () {
        const process = yield* ProcessEnv.ProcessEnv;
        const handle = yield* process.spawn({ program: "block" });

        yield* Deferred.await(started);
        yield* handle.kill(signal ? { killSignal: signal } : undefined);

        const exit = yield* handle.exit;

        expect(exit._tag).toBe("Signaled");
        expect(exit).toMatchObject({ signal: signal ?? "SIGTERM" });
        expect(yield* Deferred.isDone(stopped)).toBe(true);
      }),
      layer,
    );
  },
);

test("closing a spawn scope stops its command and leaves the sandbox alive", async () => {
  const { started, stopped, layer } = blocking();

  await inSandbox(
    Effect.gen(function* () {
      const process = yield* ProcessEnv.ProcessEnv;

      yield* Effect.gen(function* () {
        yield* process.spawn({ program: "block" });
        yield* Deferred.await(started);
      }).pipe(Effect.scoped);

      expect(yield* Deferred.isDone(stopped)).toBe(true);
      expectResult(yield* Bash.runShell("echo alive"), "alive\n");
    }),
    layer,
  );
});

test("closing the sandbox also stops processes whose caller scope is still open", async () => {
  const { started, stopped, layer } = blocking();

  await Effect.gen(function* () {
    const caller = yield* Effect.scope;

    yield* Effect.gen(function* () {
      const env = yield* Layer.build(layer);

      yield* ProcessEnv.ProcessEnv.use((process) => process.spawn({ program: "block" })).pipe(
        Effect.provideContext(env),
        Effect.provideService(Scope.Scope, caller),
      );
      yield* Deferred.await(started);
    }).pipe(Effect.scoped);

    expect(yield* Deferred.isDone(stopped)).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(memory), Effect.runPromise);
});

test("a process service cannot spawn after the layer scope ends", () =>
  Effect.gen(function* () {
    const env = yield* Layer.build(Bash.layer()).pipe(Effect.scoped);
    const process = Context.get(env, ProcessEnv.ProcessEnv);
    const error = yield* process.spawn({ program: "bash" }).pipe(Effect.flip);

    expect(error.reason).toMatchObject({ _tag: "ProcessUnavailable", program: "bash" });
  }).pipe(Effect.scoped, Effect.provide(memory), Effect.runPromise));

test("reading one line stops a live upstream command", async () => {
  const stopped = Deferred.makeUnsafe<void>();

  const feed = Command.make("feed", {
    run: () =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Deferred.succeed(stopped, undefined));
        yield* Command.write(bytes("first\nsecond\n"));

        return yield* Effect.never;
      }),
  });

  await inSandbox(
    Effect.gen(function* () {
      expectResult(yield* Bash.runShell("feed | { read; echo $REPLY; }"), "first\n");
      expect(yield* Deferred.isDone(stopped)).toBe(true);
    }),
    Bash.layer({ commands: [feed] }),
  );
});

test("a custom command can consume and produce a pipeline stream", async () => {
  const result = await inSandbox(
    Bash.runShell("printf 'abc\\ndef\\n' | copy | { read; read; echo $REPLY; }"),
    live,
  );

  expectResult(result, "def\n");
});

test("registered commands receive expanded arguments, the current directory and inline environment", async () => {
  const result = await inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work");

      return yield* Bash.runShell("cd /work && BUILD=42 inspect 'a b' \"\"");
    }),
    live,
  );

  expectResult(result, '[["a b",""],"/work","42"]', 17, "diagnostic\n");
});

test("run drains both output channels while a handler writes more than a pipe buffer", async () => {
  const chunk = bytes("x".repeat(32768));

  const many = Command.make("many", {
    run: () =>
      Effect.gen(function* () {
        const data = Stream.range(1, 32).pipe(Stream.map(() => chunk));

        yield* Command.write(data, { stream: "stderr" });
        yield* Command.write(data);

        return 0;
      }),
  });

  const result = await inSandbox(
    ProcessEnv.run({ program: "many" }),
    Bash.layer({ commands: [many] }),
  );

  expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
  expect(result.stdout.length).toBe(32 * chunk.length);
  expect(result.stderr.length).toBe(32 * chunk.length);
});
