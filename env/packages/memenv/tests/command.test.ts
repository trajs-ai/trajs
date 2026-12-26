import { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, Layer, Scope, Sink, Stdio, Stream } from "effect";
import { expect, expectTypeOf, test } from "vite-plus/test";

import { Command, Memenv } from "#/index.ts";

import { bytes, expectResult, inSandbox, text } from "./sandbox.ts";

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

const live = Memenv.layer({ commands: [logs] }).pipe(Layer.provide(Layer.succeed(Logs, source)));

test("dependencies determine the services required by a mixed registry", () => {
  const status = Command.make("status", {
    dependencies: [Status, Logs, FileSystemEnv.FileSystemEnv],
    run: () => Status.useSync(({ code }) => code),
  });

  const local = Command.make("local", {
    dependencies: [
      ProcessEnv.ProcessEnv,
      ObjectStorageEnv.ObjectStorageEnv,
      Stdio.Stdio,
      Scope.Scope,
    ],
    run: () => Effect.succeed(0),
  });

  const plain = Command.make("plain", { run: () => Effect.succeed(0) });
  const mixed = Memenv.layer({ commands: [plain, local, logs, status] });
  const builtIn = Memenv.layer({ commands: [local, plain] });

  expectTypeOf(logs).toEqualTypeOf<Command.Command<Logs>>();
  expectTypeOf(logs.run).toEqualTypeOf<Command.Run<Logs>>();
  expectTypeOf<Layer.Services<typeof mixed>>().toEqualTypeOf<Logs | Status>();
  expectTypeOf<Layer.Services<typeof builtIn>>().toEqualTypeOf<never>();
  expectTypeOf<Layer.Services<typeof live>>().toEqualTypeOf<never>();

  const missing = { run: () => Status.useSync(({ code }) => code) };

  expectTypeOf(missing).not.toExtend<Parameters<typeof Command.make<[]>>[1]>();
  expectTypeOf(missing).not.toExtend<Parameters<typeof Command.make<[typeof Logs]>>[1]>();
  expectTypeOf(mixed).not.toExtend<Layer.Layer<Memenv.Memenv, Memenv.ConfigurationError>>();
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
      const direct = yield* ProcessEnv.run({ program: "logs", args: ["build 42"] });
      const shell = yield* Memenv.runShell('logs "build 42"');

      expectResult(direct, "INFO build 42\nERROR disk\nERROR api\n");
      expect(shell).toEqual(direct);
      expectResult(yield* Memenv.runShell("logs"), "", 2, "usage: logs BUILD\n");
    }),
    live,
  ));

test("an agent stores tool output and queries it in a later invocation", () =>
  inSandbox(
    Effect.gen(function* () {
      expectResult(yield* Memenv.runShell("logs build-42 > /build.log"), "");
      expectResult(
        yield* Memenv.runShell("grep -nF ERROR /build.log | head -n 1"),
        "2:ERROR disk\n",
      );
      expectResult(yield* Memenv.runShell("logs build-42 | grep -cF ERROR"), "2\n");
    }),
    live,
  ));

test("commands receive the current sandbox's file, object and process services", async () => {
  const save = Command.make("save", {
    dependencies: [
      FileSystemEnv.FileSystemEnv,
      ObjectStorageEnv.ObjectStorageEnv,
      ProcessEnv.ProcessEnv,
    ],
    run: () =>
      Effect.gen(function* () {
        const fs = yield* FileSystemEnv.FileSystemEnv;
        const objects = yield* ObjectStorageEnv.ObjectStorageEnv;
        const result = yield* ProcessEnv.run({ program: "cat", args: ["/input"] });

        yield* objects.write("snapshot", result.stdout);
        yield* fs.write("/output", result.stdout);

        return 0;
      }),
  });

  await inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const objects = yield* ObjectStorageEnv.ObjectStorageEnv;

      yield* fs.write("/input", bytes("shared"));
      expectResult(yield* Memenv.runShell("save"), "");
      expect(yield* FileSystemEnv.readFile("/output")).toEqual(bytes("shared"));

      const saved = yield* objects.get("snapshot");

      expect(yield* saved.stream().pipe(Stream.mkUint8Array)).toEqual(bytes("shared"));
    }),
    Memenv.layer({ commands: [save] }),
  );
});

test("the same command definition uses each layer's dependencies independently", async () => {
  const run = (value: string) => {
    const layer = Memenv.layer({ commands: [logs] }).pipe(
      Layer.provide(Layer.succeed(Logs, { read: () => Stream.make(bytes(value)) })),
    );

    return inSandbox(Memenv.runShell("logs same-build"), layer);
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
    Memenv.runShell("read-note /note"),
    Memenv.layer({ commands: [read] }),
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
      expectResult(yield* ProcessEnv.run({ program: "finish" }), "", 3);
      expect(closed).toBe(true);
    }),
    Memenv.layer({ commands: [finish] }),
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
