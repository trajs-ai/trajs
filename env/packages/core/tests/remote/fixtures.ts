import { NodeServices } from "@effect/platform-node";
import { ExitStatus } from "@trajs/env/ProcessTypes";
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Cause, Effect, Layer, Queue, Schema, type Scope, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { RpcMessage, RpcSerialization, RpcTest } from "effect/rpc";
import { Socket } from "effect/socket";

type Frame = Uint8Array | string;

const closed = new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1006 }) });

const closedCause = Cause.fail(closed);

type Message = typeof RpcMessage.EncodedSchema.Type;

const isMessage = Schema.is(RpcMessage.EncodedSchema);

const binary = RpcSerialization.RpcSerialization.pipe(
  Effect.provide(RpcSerialization.layerSchemaBinary()),
  Effect.runSync,
);

export const connect = Effect.fnUntraced(function* (
  server: RemoteSocket.Server,
  onRequest?: (message: Message) => void,
) {
  const requests = yield* Queue.bounded<Frame, Socket.SocketError>(32);
  const responses = yield* Queue.bounded<Frame, Socket.SocketError>(32);

  const disconnect = Effect.sync(() => {
    for (const queue of [requests, responses]) {
      Queue.failCauseUnsafe(queue, closedCause);
      Queue.shutdownUnsafe(queue);
    }
  });

  const reader = (queue: typeof requests): Socket.Reader => ({
    pull: Queue.takeAll(queue),
    upgrade: () => Effect.die("Unexpected TLS upgrade"),
  });

  const writer = (queue: typeof requests): Socket.Writer => ({
    write: (frame) =>
      Socket.isCloseEvent(frame)
        ? disconnect
        : Queue.offer(queue, frame).pipe(
            Effect.flatMap((sent) => (sent ? Effect.void : Effect.fail(closed))),
          ),
    writeAll: (frames) =>
      Queue.offerAll(queue, frames).pipe(
        Effect.flatMap((pending) => (pending.length === 0 ? Effect.void : Effect.fail(closed))),
      ),
  });

  const incoming = reader(requests);
  const parser = binary.makeUnsafe();

  const pull = onRequest
    ? incoming.pull.pipe(
        Effect.tap((frames) =>
          Effect.sync(() => {
            for (const frame of frames) {
              for (const message of parser.decode(frame)) {
                if (!isMessage(message)) throw new Error("Invalid RPC envelope");

                onRequest(message);
              }
            }
          }),
        ),
      )
    : incoming.pull;

  const socket = Socket.make({
    reader: Effect.succeed({ ...incoming, pull }),
    writer: Effect.succeed(writer(responses)),
  });

  yield* Effect.addFinalizer(() => disconnect);

  const serving = yield* server
    .accept(socket)
    .pipe(Effect.scoped, Effect.ensuring(disconnect), Effect.forkScoped);

  const ticket = yield* Queue.take(responses).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(RemoteSocket.Ticket)),
  );

  return { ticket, reader: reader(responses), writer: writer(requests), disconnect, serving };
});

export const control = RpcTest.makeClient(Remote.childProcessSpawnerRpc);

export const sockets = (server: RemoteSocket.Server): RemoteSocket.Client => ({
  stdio: connect(server).pipe(Effect.orDie),
  pty: Effect.die("Unexpected PTY connection"),
});

export const client = (http: Remote.Client, socket: RemoteSocket.Client) =>
  Remote.layer.pipe(
    Layer.provide([Layer.succeed(Remote.Client, http), Layer.succeed(RemoteSocket.Client, socket)]),
  );

export const local = Effect.gen(function* () {
  const http = yield* control;
  const server = yield* RemoteSocket.Stdio;

  return client(http, sockets(server));
}).pipe(Layer.unwrap);

export const run = <A, E>(
  effect: Effect.Effect<A, E, Scope.Scope | Remote.RemoteChildProcessSpawner>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(
      local.pipe(Layer.provide(Remote.handlerLayer), Layer.provide(NodeServices.layer)),
    ),
    Effect.runPromise,
  );

export const text = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(Stream.decodeText, Stream.mkString);

export const input = (value: string) => Stream.make(value).pipe(Stream.encodeText);

export const native = (
  overrides: Partial<ChildProcessSpawner.ChildProcessHandle> = {},
  code?: ChildProcessSpawner.ExitCode,
) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(123),
    stdin: Sink.drain,
    stdout: Stream.empty,
    stderr: Stream.empty,
    all: Stream.merge(overrides.stdout ?? Stream.empty, overrides.stderr ?? Stream.empty),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    exitCode: code === undefined ? Effect.never : Effect.succeed(code),
    exitStatus:
      code === undefined ? Effect.never : Effect.succeed(ExitStatus.cases.Exited.make({ code })),
    isRunning: Effect.succeed(code === undefined),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    ...overrides,
  });

export const host = (spawn: ChildProcessSpawner.ChildProcessSpawner["Service"]["spawn"]) =>
  Remote.handlerLayer.pipe(
    Layer.provide(
      Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, ChildProcessSpawner.make(spawn)),
    ),
  );
