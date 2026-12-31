import { readFile } from "node:fs/promises";

import { ProcessError } from "@trajs/env/ProcessError";
import { PtyError } from "@trajs/env/PtyEnv";
import { RemoteCommandEnv, RemoteProcessEnv, RemotePtyEnv, RemoteShellEnv, RemoteSocket } from "@trajs/env/remote";
import { Context, Effect, Layer, Result, Schedule, Stream } from "effect";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { expect, test } from "vite-plus/test";

import { closed, observe, startDaemon, startLog, useDaemon } from "./fixtures.ts";

const origin = useDaemon();
const command = { program: "cat" };

const data = (url: string) =>
  RemoteSocket.clientLayer(url + "/socket").pipe(
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.build,
    Effect.map(Context.get(RemoteSocket.Client)),
  );

const control = Effect.fnUntraced(function* (url: string) {
  const context = yield* RpcClient.layerProtocolSocket({ retryPolicy: Schedule.recurs(0) }).pipe(
    Layer.provide(Socket.layerWebSocket(url)),
    Layer.provide(RpcSerialization.layerSchemaBinary()),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.build,
  );

  return yield* RpcClient.make(
    RemoteCommandEnv.commandRpc
      .prefix("command.")
      .merge(
        RemoteShellEnv.shellRpc.prefix("shell."),
        RemoteProcessEnv.processRpc.prefix("process."),
        RemotePtyEnv.ptyRpc.prefix("pty."),
      ),
  ).pipe(Effect.provide(context));
});

test("red serves namespaced binary RPC at the origin without a per-service route", () =>
  Effect.gen(function* () {
    const client = yield* control(origin());

    const [bytes, text] = yield* Effect.all(
      [
        client["command.run"]({ command: { program: "printf", args: ["command"] } }),
        client["shell.run"]({ command: { script: "printf shell" } }),
      ],
      { concurrency: "unbounded" },
    );

    expect(bytes.stdout).toEqual(new TextEncoder().encode("command"));
    expect(text.stdout).toBe("shell");
  }).pipe(Effect.scoped, Effect.runPromise));

test("concurrent starts with one ticket launch exactly one command, and reuse stays invalid after close", () =>
  Effect.gen(function* () {
    const sockets = yield* data(origin());
    const { ticket } = yield* sockets.process;
    const owner = yield* control(origin());
    const other = yield* control(origin());

    const file = yield* startLog;

    const start = {
      command: { program: "sh", args: ["-c", 'printf x >> "$1"', "--", file] },
      ticket,
    };

    const [first, second] = yield* Effect.all(
      [
        owner["process.spawn"](start).pipe(Effect.result),
        other["process.spawn"](start).pipe(Effect.result),
      ],
      { concurrency: "unbounded" },
    );

    expect([first, second].filter(Result.isSuccess)).toHaveLength(1);
    const winner = Result.isSuccess(first) ? owner : other;
    const session = Result.isSuccess(first) ? first.success : Result.getOrThrow(second);
    const rejected = Result.isFailure(first) ? first : second;
    expect(rejected).toMatchObject({ failure: { _tag: "ProcessError" } });
    expect(yield* winner["process.exit"](session)).toMatchObject({ code: 0 });
    yield* winner["process.close"](session);
    expect(yield* winner["process.spawn"](start).pipe(Effect.flip)).toBeInstanceOf(ProcessError);
    expect(yield* Effect.promise(() => readFile(file, "utf8"))).toBe("x");
  }).pipe(Effect.scoped, Effect.runPromise));

test("only the owning control connection can use or close a process", () =>
  Effect.gen(function* () {
    const sockets = yield* data(origin());
    const { ticket, stdin, stdout } = yield* sockets.process;
    const owner = yield* control(origin());
    const other = yield* control(origin());
    const session = yield* owner["process.spawn"]({ command, ticket });

    expect(yield* other["process.cancel"](session).pipe(Effect.flip)).toBeInstanceOf(ProcessError);
    yield* other["process.close"](session).pipe(
      Effect.catchIf(
        (e) => e instanceof ProcessError,
        () => Effect.void,
      ),
    );
    yield* Stream.make("ok").pipe(Stream.encodeText, Stream.run(stdin));
    expect(yield* stdout.pipe(Stream.mkUint8Array)).toEqual(Uint8Array.of(111, 107));
    expect(yield* owner["process.exit"](session)).toMatchObject({ code: 0 });
    expect(yield* other["process.exit"](session).pipe(Effect.flip)).toBeInstanceOf(ProcessError);
    yield* owner["process.close"](session);
    yield* owner["process.close"](session);
    expect(yield* owner["process.exit"](session).pipe(Effect.flip)).toBeInstanceOf(ProcessError);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a foreign PTY resize, cancellation or close cannot affect the owner's session", () =>
  Effect.gen(function* () {
    const sockets = yield* data(origin());
    const { ticket } = yield* sockets.pty;
    const owner = yield* control(origin());
    const other = yield* control(origin());
    const session = yield* owner["pty.open"]({ command, ticket });
    const resize = { ...session, size: { columns: 91, rows: 31 } };

    expect(yield* other["pty.resize"](resize).pipe(Effect.flip)).toBeInstanceOf(PtyError);
    expect(yield* other["pty.cancel"](session).pipe(Effect.flip)).toBeInstanceOf(PtyError);
    yield* other["pty.close"](session).pipe(
      Effect.catchIf(
        (e) => e instanceof PtyError,
        () => Effect.void,
      ),
    );
    yield* owner["pty.resize"](resize);
    yield* owner["pty.cancel"](session);
    yield* owner["pty.close"](session);
    yield* owner["pty.close"](session);
    expect(yield* owner["pty.resize"](resize).pipe(Effect.flip)).toBeInstanceOf(PtyError);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a failed start releases the claimed data connection and consumes the ticket", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());
    const sockets = yield* data(url);
    const { ticket } = yield* sockets.process;
    const client = yield* control(url);
    const missing = { program: "/missing-" + crypto.randomUUID() };

    const error = yield* client["process.spawn"]({ command: missing, ticket }).pipe(Effect.flip);
    expect(error).toMatchObject({ reason: { _tag: "ProcessNotFound" } });
    const dataSocket = connections.find(({ path }) => path === "/socket");

    if (!dataSocket) throw new Error("Missing session data connection");
    yield* closed(dataSocket.socket);
    expect(yield* client["process.spawn"]({ command, ticket }).pipe(Effect.flip)).toBeInstanceOf(
      ProcessError,
    );
  }).pipe(Effect.scoped, Effect.runPromise));

test("restarting red neither recycles a session id nor restores access to the old handle", () =>
  Effect.gen(function* () {
    const open = Effect.gen(function* () {
      const daemon = yield* Effect.acquireRelease(Effect.promise(startDaemon), (daemon) =>
        Effect.promise(daemon.stop),
      );

      const sockets = yield* data(daemon.url);
      const { ticket } = yield* sockets.process;
      const client = yield* control(daemon.url);
      const session = yield* client["process.spawn"]({ command, ticket });

      return { client, session };
    });

    const previous = yield* open.pipe(Effect.scoped);
    const current = yield* open;
    expect(current.session.id).not.toEqual(previous.session.id);
    expect(
      yield* current.client["process.cancel"](previous.session).pipe(Effect.flip),
    ).toBeInstanceOf(ProcessError);
    yield* current.client["process.cancel"](current.session);
  }).pipe(Effect.scoped, Effect.runPromise));
