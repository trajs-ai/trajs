import { FileHandleEnv, FileSystemEnv, ProcessEnv, CommandEnv } from "@trajs/env";
import { Context, Effect, Layer, Scope, Sink, Stdio, Stream } from "effect";
import { expect, expectTypeOf, test } from "vite-plus/test";

import { Bash, Command, type EnvirtError } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

type Files = FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv;

class Logs extends Context.Service<
  Logs,
  {
    readonly read: (build: string) => Stream.Stream<Uint8Array>;
  }
>()("test/Logs") {}

class Status extends Context.Service<Status, { readonly code: number }>()("test/Status") {}

const logs = Command.make("logs", {
  dependencies: [Logs],
  run: ({ args }) =>
    Effect.gen(function* () {
      if (args.length !== 1) {
        yield* Command.write("usage: logs BUILD\n", { stream: "stderr" });

        return 2;
      }

      const source = yield* Logs;

      yield* Command.write(source.read(args[0]));

      return 0;
    }),
});

const source: Logs["Service"] = {
  read: (build) => Stream.make(bytes(`INFO ${build}\nER`), bytes("ROR disk\nERROR api\n")),
};

const live = Bash.layer({ commands: [logs] }).pipe(Layer.provide(Layer.succeed(Logs, source)));

test("dependencies determine the services required by a mixed registry", () => {
  const status = Command.make("status", {
    dependencies: [Status, Logs, FileSystemEnv.FileSystemEnv],
    run: () => Status.useSync(({ code }) => code),
  });

  const local = Command.make("local", {
    dependencies: [ProcessEnv.ProcessEnv, FileHandleEnv.FileHandleEnv, Stdio.Stdio, Scope.Scope],
    run: () => Effect.succeed(0),
  });

  const plain = Command.make("plain", { run: () => Effect.succeed(0) });
  const mixed = Bash.layer({ commands: [plain, local, logs, status] });
  const builtIn = Bash.layer({ commands: [local, plain] });

  expectTypeOf(logs).toEqualTypeOf<Command.Command<Logs>>();
  expectTypeOf(logs.run).toEqualTypeOf<Command.Run<Logs>>();
  expectTypeOf<Layer.Services<typeof mixed>>().toEqualTypeOf<Files | Logs | Status>();
  expectTypeOf<Layer.Services<typeof builtIn>>().toEqualTypeOf<Files>();
  expectTypeOf<Layer.Services<typeof live>>().toEqualTypeOf<Files>();

  const missing = { run: () => Status.useSync(({ code }) => code) };

  expectTypeOf(missing).not.toExtend<Parameters<typeof Command.make<[]>>[1]>();
  expectTypeOf(missing).not.toExtend<Parameters<typeof Command.make<[typeof Logs]>>[1]>();
  expectTypeOf(mixed).not.toExtend<Layer.Layer<ProcessEnv.ProcessEnv, EnvirtError>>();
});

test("a wasm command delegates its name, module path and invocation to the provided WASI service", async () => {
  const sed = Command.wasm("sed", "tools/busybox.wasm");
  const shell = Bash.layer({ commands: [sed] });

  expectTypeOf<Layer.Services<typeof shell>>().toEqualTypeOf<Files | Command.Wasi>();

  const wasi = Layer.succeed(Command.Wasi, {
    run: (name, path, invocation) => {
      expect(name).toBe("sed");
      expect(path).toBe("tools/busybox.wasm");
      expect(invocation).toEqual({
        args: ["-n", "1p"],
        directory: "/",
        environment: { LANG: "C" },
      });

      return Effect.succeed(3);
    },
  });

  const result = await inSandbox(
    CommandEnv.run({ program: "sed", args: ["-n", "1p"], environment: { LANG: "C" } }),
    shell.pipe(Layer.provide(wasi)),
  );

  expectResult(result, "", 3);
});

test.each([
  { args: ["42"], code: 0, stdout: "INFO 42\nERROR disk\nERROR api\n", stderr: "" },
  { args: [], code: 2, stdout: "", stderr: "usage: logs BUILD\n" },
])(
  "a handler runs directly with test Stdio and args $args",
  async ({ args, code, stdout, stderr }) => {
    const invocation: Command.Invocation = { args, directory: "/", environment: {} };
    const output: Array<string> = [];
    const errors: Array<string> = [];

    const capture = (chunks: Array<string>) =>
      Sink.forEach((chunk: string | Uint8Array) =>
        Effect.sync(() => {
          chunks.push(typeof chunk === "string" ? chunk : text(chunk));
        }),
      );

    const io = Stdio.layerTest({ stdout: () => capture(output), stderr: () => capture(errors) });

    const result = await logs
      .run(invocation)
      .pipe(
        Effect.provideService(Logs, source),
        Effect.provide(io),
        Effect.scoped,
        Effect.runPromise,
      );

    expect(logs.name).toBe("logs");
    expect(result).toBe(code);
    expect(output.join("")).toBe(stdout);
    expect(errors.join("")).toBe(stderr);
  },
);

test("a registered command sees the same service from spawn and bash", () =>
  inSandbox(
    Effect.gen(function* () {
      const direct = yield* CommandEnv.run({ program: "logs", args: ["build 42"] });
      const shell = yield* Bash.runShell('logs "build 42"');

      expectResult(direct, "INFO build 42\nERROR disk\nERROR api\n");
      expect(shell).toEqual(direct);
      expectResult(yield* Bash.runShell("logs"), "", 2, "usage: logs BUILD\n");
    }),
    live,
  ));

test("commands share the injected files and virtual process service with bash", async () => {
  const save = Command.make("save", {
    dependencies: [FileHandleEnv.FileHandleEnv, CommandEnv.CommandEnv],
    run: () =>
      Effect.gen(function* () {
        const handles = yield* FileHandleEnv.FileHandleEnv;
        const result = yield* Bash.runShell('read -r line < input; printf %s "$line"');
        const output = yield* handles.open("/output", { access: "write" });

        yield* output.write(result.stdout);

        return 0;
      }),
  });

  await inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/input", bytes("shared\n"));
      expectResult(yield* Bash.runShell("save"), "");
      expect(yield* FileSystemEnv.readFile("/output")).toEqual(bytes("shared"));
    }),
    Bash.layer({ commands: [save] }),
  );
});

test("the same command definition uses each layer's dependencies independently", async () => {
  const run = (value: string) => {
    const layer = Bash.layer({ commands: [logs] }).pipe(
      Layer.provide(Layer.succeed(Logs, { read: () => Stream.make(bytes(value)) })),
    );

    return inSandbox(Bash.runShell("logs same-build"), layer);
  };

  const [one, two] = await Promise.all([run("one"), run("two")]);

  expectResult(one, "one");
  expectResult(two, "two");
});

test("a command can map a typed file error to a diagnostic and its own exit code", async () => {
  const read = Command.make("read-note", {
    dependencies: [FileSystemEnv.FileSystemEnv],
    run: ({ args }) =>
      FileSystemEnv.read(args[0]).pipe(
        Command.write,
        Effect.as(0),
        Effect.catchReason("FileSystemError", "FileSystemNotFound", ({ path }) =>
          Command.write("missing " + path + "\n", { stream: "stderr" }).pipe(Effect.as(4)),
        ),
      ),
  });

  const result = await inSandbox(
    Bash.runShell("read-note /note"),
    Bash.layer({ commands: [read] }),
  );

  expectResult(result, "", 4, "missing /note\n");
});

test("a custom command releases scoped resources on normal nonzero exit", async () => {
  let closed = false;

  const finish = Command.make("finish", {
    run: () =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            closed = true;
          }),
        );

        return 3;
      }),
  });

  await inSandbox(
    Effect.gen(function* () {
      expectResult(yield* CommandEnv.run({ program: "finish" }), "", 3);
      expect(closed).toBe(true);
    }),
    Bash.layer({ commands: [finish] }),
  );
});

test("write preserves bytes and leaves stdout open across consecutive calls", async () => {
  const chunks: Array<string | Uint8Array> = [];
  const binary = new Uint8Array([0, 255, 10]);

  const io = Stdio.layerTest({
    stdout: (options) => {
      expect(options?.endOnDone).toBe(false);

      return Sink.forEach((chunk: string | Uint8Array) =>
        Effect.sync(() => {
          chunks.push(chunk);
        }),
      );
    },
  });

  await Effect.gen(function* () {
    yield* Command.write("hello");
    yield* Command.write(binary);
    yield* Stream.make("工具", "\n").pipe(Command.write);
  }).pipe(Effect.provide(io), Effect.runPromise);

  expect(chunks).toEqual(["hello", binary, "工具", "\n"]);
});

test("write propagates the input stream's dependencies and errors", async () => {
  const input = Stream.fromEffect(Status.use(({ code }) => Effect.fail(code)));
  const output = Command.write(input);

  expectTypeOf<Effect.Services<typeof output>>().toEqualTypeOf<Status | Stdio.Stdio>();

  const error = await output.pipe(
    Effect.provideService(Status, { code: 42 }),
    Effect.provide(Stdio.layerTest({})),
    Effect.flip,
    Effect.runPromise,
  );

  expect(error).toBe(42);
});
