import {
  type Cause,
  Deferred,
  Effect,
  Fiber,
  Queue,
  Schedule,
  Schema,
  Semaphore,
  Sink,
  Stream,
} from "effect";
import { NetAddress } from "effect/net";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { Rpc, RpcClient, RpcGroup, RpcSerialization, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import { Socket, SocketServer } from "effect/socket";

import { platformError, processOutput, processRpc } from "#/internal/childProcessError.ts";
import { last, outputFd, type Command, type Request } from "#/internal/command.ts";
import { mapRpcError, mapRpcStreamError } from "#/internal/remoteError.ts";
import { PtyError, type PtyHandle } from "#/PtyEnv.ts";
import {
  RemoteChildProcessProtocolError,
  RemoteChildProcessSpawnerError,
  RemoteChildProcessUnavailable,
} from "#/remote/RemoteChildProcessSpawnerError.ts";
import type { Connection } from "#/remote/RemoteSocket.ts";

const fd = Schema.Natural.check(Schema.isLessThanOrEqualTo(65535));

const MaxChunkSize = 1024 * 1024;

const data = Schema.Uint8Array.check(Schema.isMaxLength(MaxChunkSize));

const error = RemoteChildProcessSpawnerError;

export const stdio = RpcGroup.make(
  Rpc.make("read", { payload: { fd }, success: data, stream: true, error }),
  Rpc.make("write", { payload: { fd, data }, error }),
  Rpc.make("end", { payload: { fd }, error }),
);

export const pty = RpcGroup.make(
  Rpc.make("read", { success: data, stream: true, error: PtyError }),
  Rpc.make("write", { payload: { data }, error: PtyError }),
);

const binary = RpcSerialization.layerSchemaBinary();

const socket = (reader: Socket.Reader, writer: Socket.Writer) =>
  Socket.make({ reader: Effect.succeed(reader), writer: Effect.succeed(writer) });

const split = (bytes: Uint8Array) =>
  bytes.length <= MaxChunkSize
    ? Stream.succeed(bytes)
    : Stream.range(0, Math.ceil(bytes.length / MaxChunkSize) - 1, 1).pipe(
        Stream.map((index) => bytes.subarray(index * MaxChunkSize, (index + 1) * MaxChunkSize)),
      );

const batchOutput = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(Stream.flatMap(split), Stream.buffer({ capacity: 8 }));

const makeInput = Effect.fnUntraced(function* <E>(
  sink: Sink.Sink<void, Uint8Array, never, E>,
  closed: E,
) {
  const queue = yield* Queue.bounded<Uint8Array, Cause.Done>(1);
  const lock = yield* Semaphore.make(1);

  const worker = yield* Stream.fromQueue(queue).pipe(
    Stream.run(sink),
    Effect.ensuring(Queue.shutdown(queue)),
    Effect.forkScoped,
  );

  const done = Fiber.join(worker);

  return {
    write: (bytes: Uint8Array) =>
      Queue.offer(queue, bytes).pipe(
        Effect.flatMap((sent) =>
          sent ? Effect.void : done.pipe(Effect.andThen(Effect.fail(closed))),
        ),
        Semaphore.withPermit(lock),
      ),
    end: Queue.end(queue).pipe(Effect.andThen(done), Semaphore.withPermit(lock)),
  };
});

const processInput = (sink: Sink.Sink<void, Uint8Array, never, PlatformError>) =>
  makeInput(
    sink.pipe(Sink.mapError(platformError)),
    error.badArgument("ChildProcess", "write", "Input is closed"),
  );

function* descriptors(request: Request) {
  const target = request.pipes.at(-1)?.to;

  for (const [name, config] of Object.entries(last(request).options.additionalFds ?? {})) {
    const fd = ChildProcess.parseFdName(name);

    if (fd === undefined) continue;

    yield {
      fd,
      input: config.type !== "output" && target !== name,
      output: config.type !== "input",
    };
  }
}

const serve = Effect.fnUntraced(function* (
  path: string,
  reader: Socket.Reader,
  writer: Socket.Writer,
  run: Effect.Effect<never, never, RpcServer.Protocol>,
) {
  const closed = yield* Deferred.make<void>();

  const protocol = yield* RpcServer.makeProtocolSocketServer.pipe(
    Effect.provideService(SocketServer.SocketServer, {
      address: NetAddress.unixPathAddress(path),
      run: (serve) =>
        serve(socket(reader, writer)).pipe(
          Effect.ignoreCause,
          Effect.ensuring(Deferred.succeed(closed, undefined)),
          Effect.andThen(Effect.never),
        ),
    }),
    Effect.provide(binary),
  );

  yield* run.pipe(
    Effect.provideService(RpcServer.Protocol, protocol),
    Effect.raceFirst(Deferred.await(closed)),
  );
});

const clientProtocol = ({ reader, writer }: Connection) =>
  RpcClient.makeProtocolSocket({ retryPolicy: Schedule.recurs(0) }).pipe(
    Effect.provideService(Socket.Socket, socket(reader, writer)),
    Effect.provide(binary),
  );

export const connect = (
  handle: ChildProcessSpawner.ChildProcessHandle,
  request: Request,
  drainFailure: Deferred.Deferred<never, PlatformError>,
) =>
  Effect.fnUntraced(function* (reader: Socket.Reader, writer: Socket.Writer) {
    const inputs = new Map([[0, yield* processInput(handle.stdin)]]);

    const outputs = new Map([
      [1, handle.stdout],
      [2, handle.stderr],
    ]);

    for (const { fd, input, output } of descriptors(request)) {
      if (input) inputs.set(fd, yield* processInput(handle.getInputFd(fd)));

      if (output) outputs.set(fd, handle.getOutputFd(fd));
    }

    for (const name of request.drain ?? []) {
      const fd = outputFd(name);
      const output = outputs.get(fd);

      if (!output) continue;

      outputs.delete(fd);
      yield* output.pipe(
        Stream.runDrain,
        Effect.tapCause((cause) => Deferred.failCause(drainFailure, cause)),
        Effect.forkScoped({ startImmediately: true }),
      );
    }

    // Descendants can keep pipes open after the process exits.
    const stop = request.untilExit
      ? handle.exitStatus.pipe(Effect.asVoid)
      : Deferred.await(drainFailure);

    const handlers = yield* stdio.toHandlers({
      read: ({ fd }) => {
        const output = outputs.get(fd) ?? Stream.empty;

        const stream =
          request.untilExit || request.drain?.length
            ? output.pipe(Stream.interruptWhen(stop))
            : output;

        return batchOutput(stream).pipe(Stream.mapError(platformError));
      },
      write: ({ fd, data }) =>
        inputs.get(fd)?.write(data) ??
        Effect.fail(error.badArgument("ChildProcess", "write", "Invalid input descriptor")),
      end: ({ fd }) =>
        inputs.get(fd)?.end ??
        Effect.fail(error.badArgument("ChildProcess", "end", "Invalid input descriptor")),
    });

    yield* serve("/stdio", reader, writer, RpcServer.make(stdio).pipe(Effect.provide(handlers)));
  });

export const client = Effect.fnUntraced(function* (connection: Connection, command: Command) {
  const protocol = yield* clientProtocol(connection);

  const rpc = yield* RpcClient.make(stdio).pipe(
    Effect.provideService(RpcClient.Protocol, protocol),
  );

  const end = (fd: number) => rpc.end({ fd }).pipe(processRpc("end"));

  const write = (fd: number, close = true) =>
    Sink.forEach((bytes: Uint8Array) =>
      split(bytes).pipe(
        Stream.runForEach((data) => rpc.write({ fd, data })),
        processRpc("write"),
      ),
    ).pipe(Sink.mapEffect(() => (close ? end(fd) : Effect.void)));

  const read = (fd: number) => {
    const stream = rpc.read({ fd }, { streamBufferSize: 1 }).pipe(processOutput);

    const sink = command.outputs.get(fd);

    return sink ? stream.pipe(Stream.transduce(sink.pipe(Sink.mapError(platformError)))) : stream;
  };

  const stdout = read(1);
  const stderr = read(2);
  const stdin = write(0, command.request.command.options.stdin?.endOnDone !== false);

  const inputs = new Set<number>();
  const outputs = new Set<number>();

  for (const { fd, input, output } of descriptors(command.request)) {
    if (input) inputs.add(fd);

    if (output) outputs.add(fd);
  }

  const getInputFd = (fd: number) => (inputs.has(fd) ? write(fd) : Sink.drain);
  const getOutputFd = (fd: number) => (outputs.has(fd) ? read(fd) : Stream.empty);

  const failure = yield* Deferred.make<never, RemoteChildProcessSpawnerError>();

  for (const [fd, source] of command.inputs) {
    // A child can stop reading stdin and still exit successfully.
    yield* source.pipe(
      Stream.mapError(platformError),
      Stream.tapCause((cause) => Deferred.failCause(failure, cause)),
      Stream.run(fd === 0 ? stdin : getInputFd(fd)),
      Effect.tapError((error) =>
        error.reason instanceof RemoteChildProcessUnavailable ||
        error.reason instanceof RemoteChildProcessProtocolError
          ? Deferred.fail(failure, error)
          : Effect.void,
      ),
      Effect.forkScoped({ startImmediately: true }),
    );
  }

  const drains = yield* Effect.forEach(command.drainSinks, (fd) =>
    read(fd).pipe(
      Stream.runDrain,
      Effect.tapCause((cause) => Deferred.failCause(failure, cause)),
      Effect.forkScoped({ startImmediately: true }),
    ),
  );

  return {
    io: {
      stdin,
      stdout,
      stderr,
      all: Stream.merge(stdout, stderr),
      getInputFd,
      getOutputFd,
      endStdin: end(0),
    },
    ioFailure: Deferred.await(failure),
    drained: Fiber.joinAll(drains),
  };
});

export const connectPty = (handle: PtyHandle, program: string) =>
  Effect.fnUntraced(function* (reader: Socket.Reader, writer: Socket.Writer) {
    const stdin = yield* makeInput(handle.input, PtyError.failed(program, "Input is closed"));

    const handlers = yield* pty.toHandlers({
      read: () => batchOutput(handle.output),
      write: ({ data }) => stdin.write(data),
    });

    yield* serve("/pty", reader, writer, RpcServer.make(pty).pipe(Effect.provide(handlers)));
  });

export const ptyClient = Effect.fnUntraced(function* (
  connection: Connection,
  failed: (cause: RpcClientError | PtyError) => PtyError,
) {
  const protocol = yield* clientProtocol(connection);
  const rpc = yield* RpcClient.make(pty).pipe(Effect.provideService(RpcClient.Protocol, protocol));

  return {
    input: Sink.forEach((bytes: Uint8Array) =>
      split(bytes).pipe(
        Stream.runForEach((data) => rpc.write({ data })),
        mapRpcError(failed),
      ),
    ),
    output: rpc.read(undefined, { streamBufferSize: 1 }).pipe(mapRpcStreamError(failed)),
  };
});
