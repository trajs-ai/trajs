import { constants, existsSync, readFileSync } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { PtyError } from "@trajs/env/PtyEnv";
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import { RemoteChildProcessSpawnerError } from "@trajs/env/remote/RemoteChildProcessSpawnerError";
import * as RemoteFileSystem from "@trajs/env/remote/RemoteFileSystem";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import {
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Redacted,
  Schedule,
  Schema,
  type Scope,
  Sink,
  Stream,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { ChildProcess } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcMessage, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { describe, expect, test } from "vite-plus/test";

const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));

const termination = fileURLToPath(new URL("./termination.ts", import.meta.url));
const observer = new URL("./observe.ts", import.meta.url).href;

const daemon = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());

  yield* fs.makeDirectory(join(directory, "workspace"));
  yield* fs.writeFileString(join(directory, "red.toml"), "forceKillAfter = 500");

  const child = yield* ChildProcess.make(
    process.execPath,
    ["--import", observer, bin, "--config", "red.toml", "--host", "127.0.0.1", "--port", "0"],
    {
      cwd: directory,
      env: { TRAJS_ORIGIN: "red", TRAJS_OVERRIDE: "initial" },
      extendEnv: true,
      forceKillAfter: "2 seconds",
    },
  );

  const ready = yield* Deferred.make<string>();
  let failure: string | undefined;

  const logs = yield* child.all.pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.runForEach((line) => {
      const match = /Listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line);

      if (line.includes("ERROR")) failure = line;

      return match ? Deferred.succeed(ready, match[1]) : Effect.void;
    }),
    Effect.forkScoped,
  );

  const origin = yield* Deferred.await(ready).pipe(
    Effect.raceFirst(
      Fiber.join(logs).pipe(
        Effect.andThen(() => Effect.die(new Error(failure ?? "red exited before listening"))),
      ),
    ),
  );

  return { origin, directory };
}).pipe(Effect.provide(NodeServices.layer));

const observed = (label: "exit" | "first" | "second") =>
  Effect.provideService(FetchHttpClient.RequestInit, { headers: { "x-red-observe": label } });

const marker = (directory: string, name: string) =>
  Effect.promise(() => expect.poll(() => existsSync(join(directory, name))).toBe(true));

const red = <E>(
  name: string,
  scenario: (server: Effect.Success<typeof daemon>) => Effect.Effect<void, E, Scope.Scope>,
) =>
  test(name, ({ signal }) =>
    daemon.pipe(Effect.flatMap(scenario), Effect.scoped, (effect) =>
      Effect.runPromise(effect, { signal }),
    ),
  );

const http = (url: string) =>
  RpcClient.layerProtocolHttp({
    url: "",
    transformClient: HttpClient.mapRequest(HttpClientRequest.setUrl(url)),
  }).pipe(Layer.provide([FetchHttpClient.layer, RpcSerialization.layerSchemaBinary()]));

const sockets = (origin: string, constructor = Socket.layerWebSocketConstructorGlobal) =>
  RemoteSocket.clientLayer(origin).pipe(Layer.provide(constructor));

const control = (origin: string) =>
  Remote.clientLayer.pipe(Layer.provide(http(origin + "/process")));

const processes = (origin: string, constructor = Socket.layerWebSocketConstructorGlobal) =>
  Remote.layer.pipe(Layer.provide([control(origin), sockets(origin, constructor)]));

const terminals = (origin: string) =>
  RemotePty.layer.pipe(
    Layer.provide([
      RemotePty.clientLayer.pipe(Layer.provide(http(origin + "/pty"))),
      sockets(origin),
    ]),
  );

const files = (origin: string) =>
  RemoteFileSystem.layer.pipe(
    Layer.provide(RemoteFileSystem.clientLayer.pipe(Layer.provide(http(origin + "/fs")))),
  );

const binary = RpcSerialization.RpcSerialization.pipe(
  Effect.provide(RpcSerialization.layerSchemaBinary()),
  Effect.runSync,
);

const isMessage = Schema.is(RpcMessage.EncodedSchema);
const data = Schema.Uint8Array.check(Schema.isMaxLength(1024 * 1024));
const decodeChunk = Schema.decodeUnknownSync(binary.codecFor(Schema.NonEmptyArray(data)));

const traffic = (mode: "observe" | "drop write acknowledgement" = "observe") => {
  const sessions: Array<{ path: string; bytes: number; writes: number }> = [];
  const dropped = Deferred.makeUnsafe<WebSocket>();

  const layer = Layer.succeed(Socket.WebSocketConstructor, (url) => {
    const session = { path: new URL(url).pathname, bytes: 0, writes: 0 };
    const incoming = binary.makeUnsafe();
    const outgoing = binary.makeUnsafe();
    let ticket = true;
    let writeId: string | number | undefined;

    sessions.push(session);

    class Connection extends WebSocket {
      override send(frame: Parameters<WebSocket["send"]>[0]) {
        if (!(frame instanceof Uint8Array)) throw new Error("Expected SchemaBinary");

        for (const message of outgoing.decode(frame)) {
          if (!isMessage(message)) throw new Error("Invalid RPC request");

          if (message._tag === "Request" && message.tag === "write") {
            session.writes++;
            writeId = message.id;
          }
        }

        super.send(frame);
      }
    }

    const ws = new Connection(url);

    ws.binaryType = "arraybuffer";
    ws.addEventListener("message", (event) => {
      if (ticket) {
        ticket = false;

        return;
      }

      for (const message of incoming.decode(new Uint8Array(event.data))) {
        if (!isMessage(message)) throw new Error("Invalid RPC response");

        if (message._tag === "Chunk") {
          for (const chunk of decodeChunk(message.values)) session.bytes += chunk.byteLength;
        }

        if (
          mode === "drop write acknowledgement" &&
          message._tag === "Exit" &&
          message.requestId === writeId
        ) {
          event.stopImmediatePropagation();
          Deferred.doneUnsafe(dropped, Effect.succeed(ws));
        }
      }
    });

    return ws;
  });

  return { layer, sessions, dropped: Deferred.await(dropped) };
};

const input = (value: string) => Stream.succeed(value).pipe(Stream.encodeText);

const text = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(Stream.decodeText, Stream.mkString);

const reply = <E, E2>(
  stream: Stream.Stream<Uint8Array, E>,
  prompt: string,
  respond: Effect.Effect<void, E2>,
) =>
  stream.pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.mapEffect(
      Effect.fnUntraced(function* (line, index) {
        if (index === 0) {
          expect(line).toBe(prompt);
          yield* respond;
        }

        return line;
      }),
    ),
    Stream.intersperse("\n"),
    Stream.mkString,
  );

const running = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;

    throw error;
  }
};

describe("remote execution", () => {
  red(
    "one origin shares a working directory across files, pipelines and terminals",
    ({ origin, directory }) =>
      Effect.gen(function* () {
        const fs = yield* RemoteFileSystem.RemoteFileSystem;
        const remote = yield* Remote.RemoteChildProcessSpawner;
        const pty = yield* RemotePty.RemotePty;

        yield* fs.writeFileString("input", "remote\n");
        expect(yield* fs.realPath("input")).toBe(join(directory, "input"));

        const pipeline = ChildProcess.make("cat", ["input"]).pipe(
          ChildProcess.pipeTo(ChildProcess.make("tr", ["a-z", "A-Z"])),
        );

        expect(yield* remote.string(pipeline)).toBe("REMOTE\n");

        const session = yield* pty.open({
          program: "/bin/sh",
          args: ["-c", "test -t 0 && test -t 1 && cat input > result && printf copied"],
        });

        expect(yield* text(session.output)).toBe("copied");
        expect(yield* session.exit).toEqual({ _tag: "Exited", code: 0 });
        expect(yield* fs.readFileString("result")).toBe("remote\n");
      }).pipe(Effect.scoped, Effect.provide([files(origin), processes(origin), terminals(origin)])),
  );

  red("relative cwd and environment inheritance resolve on red", ({ origin, directory }) =>
    Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;

      for (const extendEnv of [true, false]) {
        const child = yield* remote.spawn(
          ChildProcess.make(
            process.execPath,
            [
              "-e",
              "process.stdout.write(JSON.stringify([process.pid, process.cwd(), process.env.TRAJS_ORIGIN, process.env.TRAJS_OVERRIDE, process.argv[1]]))",
              Redacted.make("$HOME a b"),
            ],
            { cwd: "workspace", env: { TRAJS_OVERRIDE: "explicit" }, extendEnv },
          ),
        );

        expect(yield* text(child.stdout)).toBe(
          JSON.stringify([
            child.pid,
            join(directory, "workspace"),
            extendEnv ? "red" : null,
            "explicit",
            "$HOME a b",
          ]),
        );
        expect(yield* child.exitCode).toBe(0);
      }
    }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red(
    "a pipeline owns its target fd while endpoint streams and sinks run on the client",
    ({ origin }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;
        let consumed = false;
        let bytes = 0;

        const local = Stream.fromEffect(
          Effect.sync(() => {
            consumed = true;

            return Uint8Array.of(0);
          }),
        );

        const stderr = Sink.forEach((chunk: Uint8Array) =>
          Effect.sync(() => {
            bytes += chunk.byteLength;
          }),
        ).pipe(Sink.as(new Uint8Array()));

        const target = ChildProcess.make("/bin/sh", ["-c", "cat <&3; printf warning >&2"], {
          additionalFds: { fd3: { type: "input", stream: local } },
          stderr,
        });

        const command = ChildProcess.make("cat", { stdin: input("from client") }).pipe(
          ChildProcess.pipeTo(target, { to: "fd3" }),
        );

        expect(yield* remote.string(command)).toBe("from client");
        expect(consumed).toBe(false);
        expect(bytes).toBe(7);
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red("caller-owned descriptors cannot become daemon descriptors", ({ origin, directory }) =>
    Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;

      for (const stdout of [1, "inherit"] as const) {
        const command = ChildProcess.make("/bin/sh", ["-c", "touch should-not-run"], { stdout });
        const error = yield* remote.spawn(command).pipe(Effect.flip);

        expect(error.reason._tag).toBe("RemoteChildProcessBadArgument");
        expect(existsSync(join(directory, "should-not-run"))).toBe(false);
      }
    }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );
});

describe("Effect RPC interoperability", () => {
  const fd = Schema.Natural.check(Schema.isLessThanOrEqualTo(65535));
  const error = RemoteChildProcessSpawnerError;

  const stdio = RpcGroup.make(
    Rpc.make("read", { payload: { fd }, success: data, stream: true, error }),
    Rpc.make("write", { payload: { fd, data }, error }),
    Rpc.make("end", { payload: { fd }, error }),
  );

  const pty = RpcGroup.make(
    Rpc.make("read", { success: data, stream: true, error: PtyError }),
    Rpc.make("write", { payload: { data }, error: PtyError }),
  );

  const connect = Effect.fnUntraced(function* (origin: string, path: "/stdio" | "/pty") {
    const socket = yield* Socket.makeWebSocket(origin.replace("http:", "ws:") + path);
    const reader = yield* socket.reader;
    const frames = yield* reader.pull;

    expect(frames.length).toBe(1);

    const ticket = yield* Schema.decodeUnknownEffect(RemoteSocket.Ticket)(frames[0]).pipe(
      Effect.catch(() => Effect.die(new Error("Expected a WebSocket ticket"))),
    );

    const protocol = RpcClient.layerProtocolSocket({ retryPolicy: Schedule.recurs(0) }).pipe(
      Layer.provide([
        Layer.succeed(
          Socket.Socket,
          Socket.make({ reader: Effect.succeed(reader), writer: socket.writer }),
        ),
        RpcSerialization.layerSchemaBinary(),
      ]),
    );

    return { ticket, protocol };
  });

  red(
    "an independent SchemaBinary peer uses the ticket socket for read, write and end",
    ({ origin }) =>
      Effect.gen(function* () {
        const client = yield* RpcClient.make(Remote.childProcessSpawnerRpc);
        const { ticket, protocol } = yield* connect(origin, "/stdio");

        const child = yield* client.spawn({
          ticket,
          command: { command: "cat", args: [], options: {} },
          pipes: [],
        });

        yield* Effect.gen(function* () {
          const peer = yield* RpcClient.make(stdio);
          const bytes = Uint8Array.of(0, 255, 1, 2);

          yield* peer.write({ fd: 0, data: bytes });
          yield* peer.end({ fd: 0 });
          expect(yield* peer.read({ fd: 1 }).pipe(Stream.mkUint8Array)).toEqual(bytes);
          expect(yield* client["process.exitStatus"](child)).toEqual({ _tag: "Exited", code: 0 });
          yield* client.close(child);
        }).pipe(Effect.scoped, Effect.provide(protocol));
      }).pipe(
        Effect.scoped,
        Effect.provide([http(origin + "/process"), Socket.layerWebSocketConstructorGlobal]),
      ),
  );

  red("an independent SchemaBinary peer reads and writes the claimed terminal", ({ origin }) =>
    Effect.gen(function* () {
      const client = yield* RpcClient.make(RemotePty.ptyRpc);
      const { ticket, protocol } = yield* connect(origin, "/pty");

      const session = yield* client.open({
        ticket,
        command: {
          program: "/bin/sh",
          args: ["-c", 'stty -echo; echo ready; read word; printf "reply:%s" "$word"'],
        },
      });

      yield* Effect.gen(function* () {
        const peer = yield* RpcClient.make(pty);
        const write = peer.write({ data: new TextEncoder().encode("hello\n") });

        expect(yield* reply(peer.read(), "ready", write)).toBe("ready\nreply:hello");
        expect(yield* client.exit(session)).toEqual({ _tag: "Exited", code: 0 });
        yield* client.close(session);
      }).pipe(Effect.scoped, Effect.provide(protocol));
    }).pipe(
      Effect.scoped,
      Effect.provide([http(origin + "/pty"), Socket.layerWebSocketConstructorGlobal]),
    ),
  );
});

describe("WebSocket claim and session ownership", () => {
  const command = { command: "/bin/sh", args: ["-c", "printf x >> starts; exec cat"], options: {} };

  red("two concurrent claims start exactly one native command", ({ origin, directory }) =>
    Effect.gen(function* () {
      const client = yield* Remote.Client;
      const socket = yield* RemoteSocket.Client;
      const { ticket } = yield* socket.stdio;
      const claim = client.spawn({ ticket, command, pipes: [] });

      const results = yield* Effect.all([Effect.result(claim), Effect.result(claim)], {
        concurrency: "unbounded",
      });

      const winner = results.find((result) => result._tag === "Success");
      const loser = results.find((result) => result._tag === "Failure");

      if (!winner || !loser) throw new Error("Expected one accepted claim and one rejection");

      expect(loser.failure).toBeInstanceOf(RemoteChildProcessSpawnerError);
      expect(yield* client["process.isRunning"](winner.success)).toBe(true);
      yield* Effect.promise(() =>
        expect.poll(() => readFileSync(join(directory, "starts"), "utf8")).toBe("x"),
      );
      yield* client.close(winner.success);
      expect(readFileSync(join(directory, "starts"), "utf8")).toBe("x");
    }).pipe(Effect.scoped, Effect.provide([control(origin), sockets(origin)])),
  );

  red(
    "a terminal ticket cannot start a process and a failed spawn consumes its own ticket",
    ({ origin }) =>
      Effect.gen(function* () {
        const client = yield* Remote.Client;
        const socket = yield* RemoteSocket.Client;
        const terminal = yield* socket.pty;
        const { ticket } = yield* socket.stdio;

        const wrong = yield* client
          .spawn({ ticket: terminal.ticket, command, pipes: [] })
          .pipe(Effect.flip);

        const missing = yield* client
          .spawn({ ticket, command: { ...command, command: "./missing" }, pipes: [] })
          .pipe(Effect.flip);

        const replay = yield* client.spawn({ ticket, command, pipes: [] }).pipe(Effect.flip);

        expect(wrong).toBeInstanceOf(RemoteChildProcessSpawnerError);
        expect(missing).toMatchObject({
          reason: { _tag: "RemoteChildProcessSystemError", tag: "NotFound" },
        });
        expect(replay).toBeInstanceOf(RemoteChildProcessSpawnerError);
      }).pipe(Effect.scoped, Effect.provide([control(origin), sockets(origin)])),
  );

  red("losing the data connection reaps only its owner and invalidates the handle", ({ origin }) =>
    Effect.gen(function* () {
      const client = yield* Remote.Client;
      const socket = yield* RemoteSocket.Client;

      const claim = socket.stdio.pipe(
        Effect.flatMap(({ ticket }) => client.spawn({ ticket, command, pipes: [] })),
      );

      const survivor = yield* claim;
      const lost = yield* Effect.scoped(claim);

      yield* Effect.promise(() => expect.poll(() => running(lost.pid)).toBe(false));

      const error = yield* client["process.isRunning"](lost).pipe(
        Effect.repeat(Schedule.spaced("10 millis")),
        Effect.flip,
      );

      expect(error).toMatchObject({ reason: { _tag: "RemoteChildProcessInvalidHandle" } });
      expect(yield* client["process.isRunning"](survivor)).toBe(true);
      yield* client.close(survivor);
      expect(running(survivor.pid)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide([control(origin), sockets(origin)])),
  );
});

describe("independent streams and process lifetime", () => {
  red(
    "a second write depends on the first reply, and EOF leaves output and exit observable",
    ({ origin }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const child = yield* remote.spawn(
          ChildProcess.make(
            "/bin/sh",
            [
              "-c",
              'read first; echo "ack:$first"; read second; cat >/dev/null; printf "%s" "$second"; printf done >&2; exit 17',
            ],
            { stdin: { stream: "pipe", endOnDone: false } },
          ),
        );

        yield* input("one\n").pipe(Stream.run(child.stdin));

        const lines = reply(
          child.stdout,
          "ack:one",
          Effect.gen(function* () {
            expect(yield* child.isRunning).toBe(true);
            yield* input("two\n").pipe(Stream.run(child.stdin));
            yield* child.endStdin;
          }),
        );

        const [out, err, status] = yield* Effect.all(
          [lines, text(child.stderr), child.exitStatus],
          {
            concurrency: "unbounded",
          },
        );

        expect(out).toBe("ack:one\ntwo");
        expect(err).toBe("done");
        expect(status).toEqual({ _tag: "Exited", code: 17 });
        expect(yield* child.exitCode).toBe(17);
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red(
    "paused stdout stays backpressured while stderr, stdin and another session progress",
    ({ origin }) => {
      const wire = traffic();
      const size = 32 * 1024 * 1024;

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const child = yield* remote.spawn(
          ChildProcess.make(process.execPath, [
            "-e",
            `process.stdout.write(Buffer.alloc(${size}))
           process.stdin.once("data", () => process.stderr.write("accepted\\n"))`,
          ]),
        );

        const first = yield* Deferred.make<void>();
        const resume = yield* Deferred.make<void>();

        const count = yield* child.stdout.pipe(
          Stream.tap(() =>
            Deferred.succeed(first, undefined).pipe(Effect.andThen(Deferred.await(resume))),
          ),
          Stream.runFold(
            () => 0,
            (total, chunk) => total + chunk.byteLength,
          ),
          Effect.forkScoped,
        );

        yield* Deferred.await(first).pipe(
          Effect.raceFirst(
            Fiber.join(count).pipe(
              Effect.andThen(Effect.die(new Error("stdout ended before the first chunk"))),
            ),
          ),
        );
        yield* input("continue").pipe(Stream.run(child.stdin));
        expect(
          yield* child.stderr.pipe(
            Stream.decodeText,
            Stream.splitLines,
            Stream.take(1),
            Stream.mkString,
          ),
        ).toBe("accepted");

        const other = yield* remote.spawn(
          ChildProcess.make(process.execPath, [
            "-e",
            `process.stdout.write(Buffer.alloc(${size}))`,
          ]),
        );

        yield* other.stdout.pipe(Stream.runDrain);
        expect(yield* other.exitCode).toBe(0);
        expect(wire.sessions[1].bytes).toBe(size);
        expect(wire.sessions[0].bytes).toBeLessThan(size);

        yield* Deferred.succeed(resume, undefined);
        expect(yield* Fiber.join(count)).toBe(size);
        expect(yield* child.exitCode).toBe(0);
        expect(wire.sessions[0].bytes).toBe(size + "accepted\n".length);
      }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
    },
  );

  red(
    "binary input larger than one RPC payload survives an extra descriptor and half-close",
    ({ origin }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const child = yield* remote.spawn(
          ChildProcess.make("/bin/sh", ["-c", "cat <&3 >&4; printf eof"], {
            additionalFds: { fd3: { type: "input" }, fd4: { type: "output" } },
          }),
        );

        const bytes = Uint8Array.from({ length: 1024 * 1024 + 37 }, (_, index) => index % 251);

        const [size, out] = yield* Effect.all(
          [
            child.getOutputFd(4).pipe(
              Stream.runFold(
                () => 0,
                (offset, chunk) => {
                  const end = offset + chunk.byteLength;

                  expect(Buffer.compare(chunk, bytes.subarray(offset, end))).toBe(0);

                  return end;
                },
              ),
            ),
            text(child.stdout),
            Stream.succeed(bytes).pipe(Stream.run(child.getInputFd(3))),
          ],
          { concurrency: "unbounded" },
        );

        expect(size).toBe(bytes.length);
        expect(out).toBe("eof");
        expect(yield* child.exitCode).toBe(0);
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red(
    "a descendant can write to inherited output after the leader exits",
    ({ origin, directory }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        expect(yield* remote.exitCode(ChildProcess.make("mkfifo", ["gate"]))).toBe(0);

        const gate = yield* Effect.acquireRelease(
          Effect.promise(() => open(join(directory, "gate"), constants.O_RDWR)),
          (file) => Effect.promise(() => file.close()),
        );

        const child = yield* remote.spawn(
          ChildProcess.make("/bin/sh", [
            "-c",
            '(read word <gate && printf "%s" "$word" && printf warn >&2) & exit 0',
          ]),
        );

        expect(yield* child.exitStatus).toEqual({ _tag: "Exited", code: 0 });
        yield* Effect.promise(() => gate.write("tail\n"));
        expect(yield* text(child.stdout)).toBe("tail");
        expect(yield* text(child.stderr)).toBe("warn");
        yield* child.close;
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red(
    "cancelling a received exit request leaves the process available for a signal",
    ({ origin, directory }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;
        const child = yield* remote.spawn(ChildProcess.make("cat"));

        const wait = yield* child.exitStatus.pipe(observed("exit"), Effect.forkScoped);

        yield* marker(directory, "exit.received");
        expect(wait.pollUnsafe()).toBeUndefined();
        yield* Fiber.interrupt(wait);
        expect(Exit.hasInterrupts(yield* Fiber.await(wait))).toBe(true);
        yield* marker(directory, "exit.aborted");

        expect(yield* child.isRunning).toBe(true);
        yield* child.kill({ killSignal: "SIGTERM" });
        expect(yield* child.exitStatus).toEqual({ _tag: "Signaled", signal: "SIGTERM" });
        expect((yield* Effect.flip(child.exitCode)).reason).toMatchObject({
          _tag: "RemoteChildProcessSignaled",
          signal: "SIGTERM",
        });
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );

  red(
    "closing a session wakes pending reads, writes and exit observation",
    ({ origin, directory }) => {
      const wire = traffic("drop write acknowledgement");

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const child = yield* remote.spawn(
          ChildProcess.make("/bin/sh", ["-c", "printf ready; exec cat"], {
            stdin: { stream: "pipe", endOnDone: false },
          }),
        );

        const ready = yield* Deferred.make<void>();

        const reading = yield* child.stdout.pipe(
          Stream.tap(() => Deferred.succeed(ready, undefined)),
          Stream.runDrain,
          Effect.forkScoped,
        );

        yield* Deferred.await(ready).pipe(
          Effect.raceFirst(
            Fiber.join(reading).pipe(
              Effect.andThen(Effect.die(new Error("stdout ended before ready"))),
            ),
          ),
        );

        const waiting = yield* child.exitStatus.pipe(observed("exit"), Effect.forkScoped);
        const writing = yield* input("x").pipe(Stream.run(child.stdin), Effect.forkScoped);

        yield* marker(directory, "exit.received");
        yield* wire.dropped;
        expect(reading.pollUnsafe()).toBeUndefined();
        expect(writing.pollUnsafe()).toBeUndefined();
        expect(waiting.pollUnsafe()).toBeUndefined();

        yield* child.close;
        expect(Exit.hasDies(yield* Fiber.await(reading))).toBe(false);
        expect(Exit.hasDies(yield* Fiber.await(writing))).toBe(false);
        expect(Exit.hasDies(yield* Fiber.await(waiting))).toBe(false);
        expect(running(child.pid)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
    },
  );

  red("two HTTP closes wait for the same native cleanup", ({ origin, directory }) =>
    Effect.gen(function* () {
      const client = yield* Remote.Client;
      const socket = yield* RemoteSocket.Client;
      const { ticket } = yield* socket.stdio;

      const child = yield* client.spawn({
        ticket,
        command: {
          command: process.execPath,
          args: [termination],
          options: { forceKillAfter: Duration.seconds(3) },
        },
        pipes: [],
      });

      yield* marker(directory, "ready");

      const close = (label: "first" | "second") =>
        client.close(child).pipe(
          observed(label),
          Effect.tap(() => Effect.sync(() => expect(running(child.pid)).toBe(false))),
          Effect.forkScoped,
        );

      const first = yield* close("first");

      yield* marker(directory, "first.received");
      yield* marker(directory, "closing");

      const second = yield* close("second");

      yield* marker(directory, "second.received");
      expect(running(child.pid)).toBe(true);
      expect(first.pollUnsafe()).toBeUndefined();
      expect(second.pollUnsafe()).toBeUndefined();
      expect(existsSync(join(directory, "first.finished"))).toBe(false);
      expect(existsSync(join(directory, "second.finished"))).toBe(false);
      yield* Effect.promise(() => writeFile(join(directory, "release"), ""));
      yield* Fiber.joinAll([first, second]);
      expect(existsSync(join(directory, "released"))).toBe(true);
      yield* client.close(child);
    }).pipe(Effect.scoped, Effect.provide([control(origin), sockets(origin)])),
  );

  red(
    "scope cleanup terminates a rereferenced child that ignores SIGTERM and stdin EOF",
    ({ origin, directory }) =>
      Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const pid = yield* Effect.scoped(
          Effect.gen(function* () {
            const child = yield* remote.spawn(ChildProcess.make(process.execPath, [termination]));

            yield* marker(directory, "ready");
            const reref = yield* child.unref;

            yield* reref;
            expect(running(child.pid)).toBe(true);

            return child.pid;
          }),
        );

        yield* marker(directory, "closing");
        yield* Effect.promise(() => expect.poll(() => running(pid)).toBe(false));
      }).pipe(Effect.scoped, Effect.provide(processes(origin))),
  );
});

describe("terminal", () => {
  red("close reaps a terminal process that ignores hangup", ({ origin, directory }) =>
    Effect.gen(function* () {
      const pty = yield* RemotePty.RemotePty;
      const session = yield* pty.open({ program: process.execPath, args: [termination] });

      yield* marker(directory, "ready");
      const pid = Number(readFileSync(join(directory, "ready"), "utf8"));

      expect(pid).toBeGreaterThan(0);
      expect(running(pid)).toBe(true);
      yield* session.close;
      expect(running(pid)).toBe(false);
    }).pipe(
      Effect.ensuring(Effect.promise(() => writeFile(join(directory, "release"), ""))),
      Effect.scoped,
      Effect.provide(terminals(origin)),
    ),
  );

  red("invalid dimensions fail with a terminal error and leave the session usable", ({ origin }) =>
    Effect.gen(function* () {
      const pty = yield* RemotePty.RemotePty;

      const session = yield* pty.open({
        program: "/bin/sh",
        args: ["-c", "stty -echo; echo ready; read word; stty size"],
      });

      const output = yield* reply(
        session.output,
        "ready",
        Effect.gen(function* () {
          const failure = yield* session.resize({ columns: 0, rows: 24 }).pipe(Effect.flip);

          expect(failure).toBeInstanceOf(PtyError);
          yield* session.resize({ columns: 100, rows: 30 });
          yield* input("go\n").pipe(Stream.run(session.input));
        }),
      );

      expect(output).toBe("ready\n30 100");
    }).pipe(Effect.scoped, Effect.provide(terminals(origin))),
  );

  red(
    "resize and input affect the live terminal and its combined output drains after exit",
    ({ origin }) =>
      Effect.gen(function* () {
        const pty = yield* RemotePty.RemotePty;

        const session = yield* pty.open({
          program: "/bin/sh",
          args: [
            "-c",
            'stty -echo; stty size; read word; stty size; printf "out:$word"; printf ":err" >&2; exit 8',
          ],
          size: { columns: 80, rows: 24 },
        });

        const output = yield* reply(
          session.output,
          "24 80",
          Effect.gen(function* () {
            yield* session.resize({ columns: 110, rows: 33 });
            yield* input("hello\n").pipe(Stream.run(session.input));
            expect(yield* session.exit).toEqual({ _tag: "Exited", code: 8 });
          }),
        );

        expect(output).toBe("24 80\n33 110\nout:hello:err");
        yield* session.close;
      }).pipe(Effect.scoped, Effect.provide(terminals(origin))),
  );
});

describe("execution uncertainty", () => {
  red("a failed WebSocket upgrade is NotSent and sends no HTTP command", ({ origin }) => {
    let requests = 0;
    let attempts = 0;

    const unavailable = Layer.succeed(Socket.WebSocketConstructor, (url) => {
      attempts++;

      return new WebSocket(new URL("/missing", url));
    });

    const request: typeof fetch = (...args) => {
      requests++;

      return fetch(...args);
    };

    return Effect.gen(function* () {
      const remote = yield* Remote.RemoteChildProcessSpawner;
      const error = yield* remote.spawn(ChildProcess.make("cat")).pipe(Effect.flip);

      expect(error.reason).toMatchObject({
        _tag: "RemoteChildProcessUnavailable",
        method: "spawn",
        outcome: "NotSent",
      });
      expect(attempts).toBe(1);
      expect(requests).toBe(0);
    }).pipe(
      Effect.scoped,
      Effect.provide(processes(origin, unavailable)),
      Effect.provideService(FetchHttpClient.Fetch, request),
    );
  });

  red(
    "losing the response after a real spawn reports Unknown without replay",
    ({ origin, directory }) => {
      const path = join(directory, "starts");
      const events: Array<string> = [];

      const sockets = Layer.succeed(Socket.WebSocketConstructor, (url) => {
        const ws = new WebSocket(url);

        ws.addEventListener("message", () => events.push("ticket"), { once: true });

        return ws;
      });

      const request: typeof fetch = async (...args) => {
        events.push("request");

        const response = await fetch(...args);

        await response.arrayBuffer();
        await expect.poll(() => readFileSync(path, "utf8")).toBe("x");
        events.push("executed");

        throw new TypeError("lost response");
      };

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;
        const command = ChildProcess.make("/bin/sh", ["-c", "printf x >> starts"]);
        const error = yield* remote.spawn(command).pipe(Effect.flip);

        expect(error.reason).toMatchObject({
          _tag: "RemoteChildProcessUnavailable",
          method: "spawn",
          outcome: "Unknown",
        });
        expect(events).toEqual(["ticket", "request", "executed"]);
        expect(readFileSync(path, "utf8")).toBe("x");
      }).pipe(
        Effect.scoped,
        Effect.provide(processes(origin, sockets)),
        Effect.provideService(FetchHttpClient.Fetch, request),
      );
    },
  );

  red(
    "a write committed before acknowledgement loss is never replayed",
    ({ origin, directory }) => {
      const wire = traffic("drop write acknowledgement");

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const child = yield* remote.spawn(
          ChildProcess.make("/bin/sh", ["-c", "exec cat >> writes"], {
            stdin: { stream: "pipe", endOnDone: false },
          }),
        );

        const writing = yield* input("x").pipe(Stream.run(child.stdin), Effect.forkScoped);

        const ws = yield* wire.dropped.pipe(
          Effect.raceFirst(
            Fiber.join(writing).pipe(
              Effect.andThen(Effect.die(new Error("write completed without its acknowledgement"))),
            ),
          ),
        );

        const path = join(directory, "writes");

        yield* Effect.promise(() => expect.poll(() => readFileSync(path, "utf8")).toBe("x"));
        expect(writing.pollUnsafe()).toBeUndefined();
        ws.close();

        const failure = yield* Fiber.join(writing).pipe(Effect.flip);

        expect(failure.reason).toMatchObject({
          _tag: "RemoteChildProcessUnavailable",
          outcome: "Unknown",
        });
        expect(wire.sessions).toHaveLength(1);
        expect(wire.sessions[0].writes).toBe(1);
        expect(readFileSync(path, "utf8")).toBe("x");
      }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
    },
  );
});

describe("remote draining", () => {
  for (const [method, expected, bytes] of [
    ["exitCode", 0, 0],
    ["string", "done", 4],
  ] as const) {
    red(`${method} drains unused additional output on red`, ({ origin }) => {
      const wire = traffic();

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const command = ChildProcess.make(
          "/bin/sh",
          ["-c", "head -c 4194304 /dev/zero >&3 && printf done || exit 1"],
          { additionalFds: { fd3: { type: "output" } } },
        );

        const result = yield* remote[method](command).pipe(Effect.forkScoped);

        yield* Effect.promise(() =>
          expect
            .poll(() => result.pollUnsafe(), { message: "command blocked writing fd3" })
            .toBeDefined(),
        );
        expect(yield* Fiber.join(result)).toBe(expected);
        expect(wire.sessions).toMatchObject([{ bytes }]);
      }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
    });
  }

  for (const size of [64 * 1024, 4 * 1024 * 1024]) {
    red(
      `the pipeline returns only its result for ${size} intermediate and stderr bytes`,
      ({ origin }) => {
        const wire = traffic();

        return Effect.gen(function* () {
          const remote = yield* Remote.RemoteChildProcessSpawner;

          const source = ChildProcess.make(process.execPath, [
            "-e",
            `process.stdout.write(Buffer.alloc(${size}))`,
          ]);

          const count = ChildProcess.make("/bin/sh", [
            "-c",
            `wc -c; head -c ${size} /dev/zero >&2`,
          ]);

          const result = yield* remote.string(source.pipe(ChildProcess.pipeTo(count)));

          expect(result.trim()).toBe(String(size));
          expect(wire.sessions).toHaveLength(1);
          expect(wire.sessions[0]).toMatchObject({
            path: "/stdio",
            bytes: Buffer.byteLength(result),
          });
        }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
      },
    );

    red(`exitCode returns no output payload for ${size} bytes on each descriptor`, ({ origin }) => {
      const wire = traffic();

      return Effect.gen(function* () {
        const remote = yield* Remote.RemoteChildProcessSpawner;

        const noisy = ChildProcess.make(process.execPath, [
          "-e",
          `process.stdout.write(Buffer.alloc(${size})); process.stderr.write(Buffer.alloc(${size})); process.exitCode = 13`,
        ]);

        expect(yield* remote.exitCode(noisy)).toBe(13);
        expect(wire.sessions).toHaveLength(1);
        expect(wire.sessions[0]).toMatchObject({ path: "/stdio", bytes: 0 });
      }).pipe(Effect.scoped, Effect.provide(processes(origin, wire.layer)));
    });
  }
});
