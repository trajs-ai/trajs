import { type Cause, Deferred, Effect, Layer, Option, Queue, Schema, Sink, Stream } from "effect";
import * as Process from "effect/process";
import { RpcTest } from "effect/rpc";
import { expect, expectTypeOf, test } from "vite-plus/test";

import {
  ChildProcess,
  ChildProcessSpawner,
  ProcessEnv,
  ProcessError,
  ExitStatus,
  PtyEnv,
  CommandEnv,
  ShellEnv,
} from "#/index.ts";
import { RpcProcessEnv, RpcPtyEnv, RpcCommandEnv } from "#/rpc/index.ts";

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

test("run RPC forwards argv and errors without a process service", () =>
  Effect.gen(function* () {
    const client = yield* RpcTest.makeClient(RpcCommandEnv.commandRpc);

    const remote = RpcCommandEnv.layer.pipe(
      Layer.provide(Layer.succeed(RpcCommandEnv.Client, client)),
    );

    expect(yield* CommandEnv.run(command).pipe(Effect.provide(remote))).toEqual(result);

    const error = yield* CommandEnv.run({ program: "missing" }).pipe(
      Effect.provide(remote),
      Effect.flip,
    );

    expect(error.reason._tag).toBe("ProcessNotFound");
  }).pipe(
    Effect.scoped,
    Effect.provide(
      RpcCommandEnv.handlerLayer.pipe(
        Layer.provide(
          Layer.succeed(CommandEnv.CommandEnv, {
            run: (request) => {
              if (request.program === "missing")
                return Effect.fail(ProcessError.notFound("missing"));

              expect(request).toEqual(command);

              return Effect.succeed(result);
            },
          }),
        ),
      ),
    ),
    Effect.runPromise,
  ));

const echo = Layer.succeed(ProcessEnv.ProcessEnv, {
  spawn: () =>
    Effect.gen(function* () {
      const output = yield* Queue.bounded<Uint8Array, Cause.Done>(1);
      const done = yield* Deferred.make<ExitStatus>();

      return {
        stdin: Sink.fromQueue(output).pipe(
          Sink.mapEffect(() => Deferred.succeed(done, reported).pipe(Effect.asVoid)),
        ),
        stdout: Stream.fromQueue(output),
        stderr: Stream.empty,
        exit: Deferred.await(done),
        cancel: Deferred.succeed(done, ExitStatus.cases.Cancelled.make({})).pipe(Effect.asVoid),
      };
    }),
});

test("RPC sends input before EOF and runs one stdin sink for all writes", () =>
  Effect.gen(function* () {
    const client = yield* RpcTest.makeClient(RpcProcessEnv.processRpc);

    const remote = RpcProcessEnv.layer.pipe(
      Layer.provide(Layer.succeed(RpcProcessEnv.Client, client)),
    );

    const host = yield* ProcessEnv.ProcessEnv.pipe(Effect.provide(remote));
    const handle = yield* host.spawn(command);
    const seen = yield* Deferred.make<void>();

    const input = Stream.make(first).pipe(
      Stream.concat(Stream.fromEffect(Deferred.await(seen).pipe(Effect.as(second)))),
    );

    const [stdout, exit] = yield* Effect.all(
      [
        handle.stdout.pipe(
          Stream.tap(() => Deferred.succeed(seen, undefined)),
          Stream.mkUint8Array,
        ),
        handle.exit,
        input.pipe(Stream.run(handle.stdin)),
      ],
      { concurrency: "unbounded" },
    );

    expect(stdout).toEqual(Uint8Array.of(0, 255, 1, 2));
    expect(exit).toEqual(reported);
    expect(yield* handle.exit).toEqual(exit);
    expect(yield* Stream.make(first).pipe(Stream.run(handle.stdin), Effect.flip)).toBeInstanceOf(
      ProcessError,
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(RpcProcessEnv.handlerLayer.pipe(Layer.provide(echo))),
    Effect.runPromise,
  ));

test("RPC confines each handle to its client and closes it once", async () => {
  let closed = 0;

  const host = Layer.succeed(ProcessEnv.ProcessEnv, {
    spawn: () =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            closed++;
          }),
        );

        return {
          stdin: Sink.drain,
          stdout: Stream.empty,
          stderr: Stream.empty,
          exit: Effect.succeed(reported),
          cancel: Effect.void,
        };
      }),
  });

  await Effect.gen(function* () {
    const owner = yield* RpcTest.makeClient(RpcProcessEnv.processRpc);
    const other = yield* RpcTest.makeClient(RpcProcessEnv.processRpc);
    const ref = yield* owner.spawn({ command });

    expect(yield* other.exit(ref).pipe(Effect.flip)).toBeInstanceOf(ProcessError);
    yield* other.close(ref);
    expect(closed).toBe(0);
    expect(yield* owner.exit(ref)).toEqual(reported);
    yield* owner.close(ref);
    yield* owner.close(ref);
    expect(closed).toBe(1);
  }).pipe(
    Effect.scoped,
    Effect.provide(RpcProcessEnv.handlerLayer.pipe(Layer.provide(host))),
    Effect.runPromise,
  );

  expect(closed).toBe(1);
});

test("PTY RPC forwards each input before the next is produced", async () => {
  const writes: Array<Uint8Array> = [];

  const host = Layer.succeed(PtyEnv.PtyEnv, {
    open: () =>
      Effect.succeed({
        output: Stream.empty,
        input: Sink.forEach((data: Uint8Array) =>
          Effect.sync(() => {
            writes.push(data);
          }),
        ),
        resize: () => Effect.void,
        exit: Effect.succeed(reported),
        cancel: Effect.void,
      }),
  });

  await Effect.gen(function* () {
    const client = yield* RpcTest.makeClient(RpcPtyEnv.ptyRpc);
    const remote = RpcPtyEnv.layer.pipe(Layer.provide(Layer.succeed(RpcPtyEnv.Client, client)));
    const pty = yield* PtyEnv.PtyEnv.pipe(Effect.provide(remote));
    const session = yield* pty.open(command);

    yield* Stream.make(first).pipe(
      Stream.concat(
        Stream.fromEffect(
          Effect.sync(() => {
            expect(writes).toEqual([first]);

            return second;
          }),
        ),
      ),
      Stream.run(session.input),
    );

    expect(writes).toEqual([first, second]);
  }).pipe(
    Effect.scoped,
    Effect.provide(RpcPtyEnv.handlerLayer.pipe(Layer.provide(host))),
    Effect.runPromise,
  );
});
