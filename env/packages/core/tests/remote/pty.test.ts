import { ExitStatus, PtyEnv } from "@trajs/env";
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Deferred, Effect, Fiber, Layer, Sink, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { expect, test } from "vite-plus/test";

import { connect, control, host, input, native, text } from "./fixtures.ts";

const command = { program: "shell", args: ["-i"], size: { columns: 80, rows: 24 } };
const status = ExitStatus.cases.ReportedCode.make({ code: 7 });

const terminal = (open: PtyEnv.PtyEnv["open"]) =>
  Effect.gen(function* () {
    const rpc = yield* RpcTest.makeClient(RemotePty.ptyRpc);
    const server = yield* RemoteSocket.Pty;

    return RemotePty.layer.pipe(
      Layer.provide([
        Layer.succeed(RemotePty.Client, rpc),
        Layer.succeed(RemoteSocket.Client, {
          stdio: Effect.die("Unexpected stdio connection"),
          pty: connect(server).pipe(Effect.orDie),
        }),
      ]),
    );
  }).pipe(
    Layer.unwrap,
    Layer.provide(RemotePty.handlerLayer),
    Layer.provide(Layer.succeed(PtyEnv.PtyEnv, { open })),
  );

const handle: PtyEnv.PtyHandle = {
  input: Sink.drain,
  output: Stream.empty,
  exit: Effect.succeed(status),
  resize: () => Effect.void,
  cancel: Effect.void,
};

test("terminal input and resize reach the same session and output drains after exit", () => {
  const received = Deferred.makeUnsafe<string>();
  const tail = Deferred.makeUnsafe<void>();
  const sizes: Array<PtyEnv.Size> = [];
  let releases = 0;

  const layer = terminal((request) =>
    Effect.gen(function* () {
      expect(request).toEqual(command);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          releases++;
        }),
      );

      return {
        ...handle,
        input: Sink.forEach((bytes: Uint8Array) =>
          Deferred.succeed(received, new TextDecoder().decode(bytes)),
        ),
        output: Stream.make("prompt>").pipe(
          Stream.concat(Stream.fromEffect(Deferred.await(tail).pipe(Effect.as("done\r\n")))),
          Stream.encodeText,
        ),
        resize: (size) =>
          Effect.sync(() => {
            sizes.push(size);
          }),
      };
    }),
  );

  return Effect.gen(function* () {
    const pty = yield* RemotePty.RemotePty;
    const session = yield* pty.open(command);
    const output = yield* text(session.output).pipe(Effect.forkScoped);
    const size = { columns: 120, rows: 40 };

    yield* session.resize(size);
    yield* input("a").pipe(Stream.run(session.input));
    expect(yield* Deferred.await(received)).toBe("a");
    expect(sizes).toEqual([size]);
    expect(yield* session.exit).toEqual(status);
    expect(output.pollUnsafe()).toBeUndefined();
    expect(releases).toBe(0);
    yield* Deferred.succeed(tail, undefined);
    expect(yield* Fiber.join(output)).toBe("prompt>done\r\n");
    yield* session.close;
    yield* session.close;
    expect(releases).toBe(1);
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("terminal EOF does not cancel the session, and cancel leaves exit observable", () => {
  const cancelled = Deferred.makeUnsafe<void>();

  const layer = terminal(() =>
    Effect.succeed({
      ...handle,
      output: input("last"),
      cancel: Deferred.succeed(cancelled, undefined).pipe(Effect.asVoid),
      exit: Deferred.await(cancelled).pipe(Effect.as(ExitStatus.cases.Cancelled.make({}))),
    }),
  );

  return Effect.gen(function* () {
    const pty = yield* RemotePty.RemotePty;
    const session = yield* pty.open(command);

    expect(yield* text(session.output)).toBe("last");
    expect(yield* Deferred.isDone(cancelled)).toBe(false);
    yield* session.cancel;
    expect(yield* session.exit).toEqual({ _tag: "Cancelled" });
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("terminal open and resize failures retain their platform reasons", () => {
  const layer = terminal(({ program }) =>
    program === "missing"
      ? Effect.fail(PtyEnv.PtyError.unavailable(program, "no terminal"))
      : Effect.succeed({
          ...handle,
          resize: () => Effect.fail(PtyEnv.PtyError.failed(program, "cannot resize")),
        }),
  );

  return Effect.gen(function* () {
    const pty = yield* RemotePty.RemotePty;
    const open = yield* pty.open({ program: "missing" }).pipe(Effect.flip);
    const session = yield* pty.open(command);
    const resize = yield* session.resize(command.size).pipe(Effect.flip);

    expect(open.reason).toMatchObject({ _tag: "PtyUnavailable", program: "missing" });
    expect(resize.reason).toMatchObject({ _tag: "PtyFailed", program: "shell" });
    expect(yield* session.exit).toEqual(status);
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);
});

test("process and terminal registries cannot claim each other's tickets", () => {
  const released: Array<string> = [];

  const process = Layer.merge(
    Layer.effect(Remote.Client, control),
    Layer.effect(RemoteSocket.Stdio, RemoteSocket.Stdio),
  ).pipe(
    Layer.provide(
      host(() =>
        Effect.acquireRelease(Effect.succeed(native()), () =>
          Effect.sync(() => {
            released.push("process");
          }),
        ),
      ),
    ),
  );

  const pty = Layer.merge(
    Layer.effect(RemotePty.Client, RpcTest.makeClient(RemotePty.ptyRpc)),
    Layer.effect(RemoteSocket.Pty, RemoteSocket.Pty),
  ).pipe(
    Layer.provide(RemotePty.handlerLayer),
    Layer.provide(
      Layer.succeed(PtyEnv.PtyEnv, {
        open: () =>
          Effect.acquireRelease(Effect.succeed(handle), () =>
            Effect.sync(() => {
              released.push("pty");
            }),
          ),
      }),
    ),
  );

  return Effect.gen(function* () {
    const process = yield* Remote.Client;
    const pty = yield* RemotePty.Client;
    const stdio = yield* connect(yield* RemoteSocket.Stdio);
    const terminal = yield* connect(yield* RemoteSocket.Pty);
    const request = { command: { command: "test", args: [], options: {} }, pipes: [] };

    yield* Effect.flip(pty.open({ ticket: stdio.ticket, command }));
    yield* Effect.flip(process.spawn({ ticket: terminal.ticket, ...request }));

    const child = yield* process.spawn({ ticket: stdio.ticket, ...request });
    const session = yield* pty.open({ ticket: terminal.ticket, command });

    yield* Effect.flip(process["process.isRunning"](session));
    yield* Effect.flip(pty.resize({ id: child.id, size: command.size }));
    expect(released).toEqual([]);
    yield* process.close(child);
    expect(released).toEqual(["process"]);
    expect(yield* pty.exit(session)).toEqual(status);
    yield* pty.close(session);
    expect(released).toEqual(["process", "pty"]);
  }).pipe(Effect.scoped, Effect.provide([process, pty]), Effect.runPromise);
});
