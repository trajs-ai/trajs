import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Bash, Command } from "@trajs/envirt";
import { Context, Effect, Layer, Option, Stream } from "effect";
import { expect, expectTypeOf, onTestFinished, test } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

import { bytes, commands, expectResult, inSandbox, text } from "./sandbox.ts";

test("core file commands work without registering WASM modules", async () => {
  const result = await inSandbox(
    Bash.runShell(`mkdir work
      echo ok > work/src
      cp work/src copy
      mv copy work/dst
      rm work/src
      ls work
      cat work/dst`),
    NodeBash.layer(),
  );

  expectResult(result, "dst\nok\n");
});

test("bash and WASI commands read and update the same files", () =>
  inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.makeDirectory("/work");

      const result = yield* Bash.runShell(
        `echo before > /source
         cd /work
         cp ../source "a b"
         sed -i 's/before/after/' "a b"
         read -r line < "a b"
         echo "$line"
         cat /source`,
      );

      expectResult(result, "after\nbefore\n");
      expect(text(yield* FileSystemEnv.readFile("/work/a b"))).toBe("after\n");
    }),
  ));

test("a pipeline streams from bash through two WASI commands into a redirection", () =>
  inSandbox(
    Effect.gen(function* () {
      const script = "printf 'hello\\nworld\\n' | sed 's/hello/你好/' | tee saved > result";

      expectResult(yield* Bash.runShell(script), "");
      expectResult(yield* Bash.runShell("cat < result"), "你好\nworld\n");
      expectResult(yield* Bash.runShell("cat saved"), "你好\nworld\n");
    }),
  ));

test("registered Effect commands and WASI share handles, files and pipes", () => {
  class Line extends Context.Service<Line, string>()("test/Line") {}

  const append = Command.make("append", {
    dependencies: [FileHandleEnv.FileHandleEnv, FileSystemEnv.FileSystemEnv, Line],
    run: () =>
      Effect.gen(function* () {
        const handles = yield* FileHandleEnv.FileHandleEnv;
        const handle = yield* handles.open("/note", { access: "append" });

        yield* handle.write(bytes(yield* Line));
        yield* Command.write(FileSystemEnv.read("/note"));

        return 0;
      }),
  });

  const layer = NodeBash.layer({ commands: [append, ...commands] });

  expectTypeOf<Layer.Services<typeof layer>>().toEqualTypeOf<Line>();

  return inSandbox(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;

      yield* fs.write("/source", bytes("one\n"));
      expectResult(yield* Bash.runShell("cp source note && append | sed 's/two/2/'"), "one\n2\n");
      expectResult(yield* Bash.runShell("cat note"), "one\ntwo\n");
    }),
    layer.pipe(Layer.provide(Layer.succeed(Line, "two\n"))),
  );
});

test("exported variables reach the guest only for the current invocation", () =>
  inSandbox(
    Effect.gen(function* () {
      const script = `local=private
        export MSG="hello world"
        NODE_OPTIONS=invalid printenv MSG PWD NODE_OPTIONS
        printenv local NODE_OPTIONS PATH HOME`;

      expectResult(yield* Bash.runShell(script), "hello world\n/\ninvalid\n", 1);
      expectResult(yield* Bash.runShell("printenv MSG"), "", 1);
    }),
  ));

test("nonzero exits, stderr redirection and shell recovery keep their shell semantics", () =>
  inSandbox(
    Effect.gen(function* () {
      const message = "head: cannot open 'missing' for reading: No such file or directory\n";

      expectResult(yield* Bash.runShell("head missing"), "", 1, message);

      const result = yield* Bash.runShell("head missing 2> log || echo failed=$?; cat log");

      expectResult(result, "failed=1\n" + message);
    }),
  ));

test("early pipeline exit stops an unbounded WASI producer", () =>
  inSandbox(
    Effect.gen(function* () {
      expectResult(yield* Bash.runShell("yes done | head -n 1"), "done\n");
    }),
  ));

test("explicit input redirection leaves the pipe available for the next builtin", () =>
  inSandbox(
    Effect.gen(function* () {
      const script = `echo file > file
        echo input | { sed -n 1p file </dev/null; read line; echo "$line"; }`;

      expectResult(yield* Bash.runShell(script), "file\ninput\n");
    }),
  ));

const temporary = async () => {
  const parent = await mkdtemp(join(tmpdir(), "envirt-test-"));

  onTestFinished(() => rm(parent, { recursive: true }));

  return parent;
};

test("each build owns one root and removes only that directory", async () => {
  const parent = await temporary();
  const layer = NodeBash.layer({ commands, tempDirectory: parent });

  await inSandbox(
    Effect.gen(function* () {
      expectResult(yield* Bash.runShell("echo outer | tee note > /dev/null"), "");

      const roots = yield* Effect.promise(() => readdir(parent));

      expect(roots).toHaveLength(1);

      const note = join(parent, roots[0], "note");

      expect(yield* Effect.promise(() => readFile(note, "utf8"))).toBe("outer\n");

      const inner = yield* Bash.runShell("test ! -e note && echo inner > note && cat note").pipe(
        Effect.provide(layer, { local: true }),
      );

      expectResult(inner, "inner\n");
      expect(yield* Effect.promise(() => readdir(parent))).toEqual(roots);
      expectResult(yield* Bash.runShell("cat note"), "outer\n");
    }),
    layer,
  );

  expect(await readdir(parent)).toEqual([]);
});

test("registration failures release the temporary directory", async () => {
  const parent = await temporary();

  const layer = NodeBash.layer({
    tempDirectory: parent,
    commands: [Command.wasm("echo", "unused.wasm")],
  });

  const error = await Effect.void.pipe(Effect.provide(layer), Effect.flip, Effect.runPromise);

  expect(error.reason).toMatchObject({ _tag: "EnvirtReservedCommand", name: "echo" });
  expect(await readdir(parent)).toEqual([]);
});

test("closing the layer stops a live command even while its caller scope stays open", async () => {
  const parent = await temporary();
  const layer = NodeBash.layer({ tempDirectory: parent, commands });

  const running = Effect.gen(function* () {
    const process = yield* ProcessEnv.ProcessEnv;
    const handle = yield* process.spawn({ program: "yes" });

    expect(Option.isSome(yield* handle.stdout.pipe(Stream.runHead))).toBe(true);

    return handle;
  }).pipe(Effect.provide(layer));

  const exit = await running.pipe(
    Effect.flatMap((handle) => handle.exit),
    Effect.scoped,
    Effect.runPromise,
  );

  expect(exit).toMatchObject({ _tag: "Signaled", signal: "SIGTERM" });
  expect(await readdir(parent)).toEqual([]);
});
