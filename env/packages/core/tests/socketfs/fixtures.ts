import { NodeFileSystem } from "@effect/platform-node";
import { ProcessEnv, type ProcessHandle } from "@trajs/env/ProcessEnv";
import { ProcessError } from "@trajs/env/ProcessError";
import { type Command, ExitStatus } from "@trajs/env/ProcessTypes";
import * as SocketFileSystem from "@trajs/env/socketfs/SocketFileSystem";
import {
  Cause,
  Context,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Predicate,
  Queue,
  Sink,
  Stream,
} from "effect";
import { ChildProcessSpawner } from "effect/process";
import * as Stdio from "effect/Stdio";

const subject: typeof SocketFileSystem & {
  readonly clientLayer?: SocketFileSystem.ClientLayer;
  readonly serverLayer?: SocketFileSystem.ServerLayer;
} = SocketFileSystem;

export const connect = Effect.fnUntraced(function* (
  env: ProcessEnv,
  command: Command = { program: "socketfs" },
) {
  if (!subject.clientLayer) throw new Error("SocketFileSystem.clientLayer is not implemented");

  return yield* subject
    .clientLayer(command)
    .pipe(
      Layer.provide(Layer.succeed(ProcessEnv, env)),
      Layer.build,
      Effect.map(Context.get(SocketFileSystem.SocketFileSystem)),
    );
});

const output = (queue: Queue.Queue<Uint8Array, Cause.Done>) =>
  Sink.forEach((data: string | Uint8Array) =>
    Queue.offer(
      queue,
      Predicate.isString(data) ? new TextEncoder().encode(data) : Uint8Array.from(data),
    ),
  );

export const server = Effect.fnUntraced(function* (
  host: FileSystem.FileSystem,
  eof: Effect.Effect<void> = Effect.never,
) {
  const scope = yield* Effect.scope;

  const spawn: ProcessEnv["spawn"] = Effect.fnUntraced(function* (command: Command) {
    if (!subject.serverLayer) throw new Error("SocketFileSystem.serverLayer is not implemented");

    const stdin = yield* Queue.bounded<Uint8Array, Cause.Done>(8);
    const stdout = yield* Queue.bounded<Uint8Array, Cause.Done>(8);
    const stderr = yield* Queue.bounded<Uint8Array, Cause.Done>(8);

    const stdio = Stdio.layerTest({
      stdin: Stream.fromQueue(stdin).pipe(Stream.interruptWhen(eof)),
      stdout: () => output(stdout),
      stderr: () => output(stderr),
    });

    // Keep the host alive independently of the client so only EOF can finish a normal session.
    const fiber = yield* subject.serverLayer.pipe(
      Layer.provide(stdio),
      Layer.provide(Layer.succeed(FileSystem.FileSystem, host)),
      Layer.launch,
      Effect.ensuring(Queue.end(stdout)),
      Effect.ensuring(Queue.end(stderr)),
      Effect.forkIn(scope),
    );

    return {
      stdin: Sink.forEach((bytes: Uint8Array) => Queue.offer(stdin, Uint8Array.from(bytes))).pipe(
        Sink.mapEffect(() => Queue.end(stdin).pipe(Effect.asVoid)),
      ),
      stdout: Stream.fromQueue(stdout),
      stderr: Stream.fromQueue(stderr),
      exit: Fiber.await(fiber).pipe(
        Effect.flatMap((exit) =>
          Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)
            ? Effect.fail(ProcessError.failed(command.program, exit.cause))
            : Effect.succeed(
                ExitStatus.cases.Exited.make({ code: ChildProcessSpawner.ExitCode(0) }),
              ),
        ),
      ),
      cancel: Fiber.interrupt(fiber),
    } satisfies ProcessHandle;
  });

  return { spawn };
});

export const client = (host: FileSystem.FileSystem) =>
  server(host).pipe(Effect.flatMap((env) => connect(env)));

export const sandbox = Effect.gen(function* () {
  const host = yield* FileSystem.FileSystem;
  const root = yield* host.makeTempDirectoryScoped({ prefix: "socketfs-" });

  return { host, root };
}).pipe(Effect.provide(NodeFileSystem.layer));

export const file = (overrides: Partial<FileSystem.File>): FileSystem.File => ({
  [FileSystem.FileTypeId]: FileSystem.FileTypeId,
  stat: Effect.die("unexpected stat"),
  seek: () => Effect.die("unexpected seek"),
  sync: Effect.die("unexpected sync"),
  read: () => Effect.die("unexpected read"),
  readAlloc: () => Effect.die("unexpected readAlloc"),
  truncate: () => Effect.die("unexpected truncate"),
  write: () => Effect.die("unexpected write"),
  writeAll: () => Effect.die("unexpected writeAll"),
  ...overrides,
});
