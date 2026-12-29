import { Effect, Layer, Option, Schema, Stream } from "effect";
import { RpcClientError as RpcClientErrorModule, RpcTest } from "effect/rpc";
import { expect, test, vi } from "vite-plus/test";

import * as FileSystemEnv from "#/FileSystemEnv.ts";
import { FileSystemError, FileSystemUnavailable } from "#/FileSystemError.ts";
import type { Entry, Info } from "#/FileSystemTypes.ts";
import {
  Client,
  fileSystemRpc,
  handlerLayer,
  layer as rpcFileSystem,
} from "#/rpc/RpcFileSystemEnv.ts";

const bytes = new Uint8Array([1, 2, 3]);

const hostLayer = (written: Array<Uint8Array>) =>
  Layer.succeed(FileSystemEnv.FileSystemEnv, {
    stat: (path) =>
      path === "/file"
        ? Effect.succeed<Info>({ type: "file", size: bytes.length, modifiedAt: Option.none() })
        : Effect.fail(FileSystemError.notFound(path)),
    readDirectory: () => Effect.succeed<ReadonlyArray<Entry>>([{ name: "file", type: "file" }]),
    createFile: (path) =>
      path === "/file" ? Effect.fail(FileSystemError.alreadyExists(path)) : Effect.void,
    makeDirectory: (path) =>
      path === "/directory" ? Effect.void : Effect.fail(FileSystemError.alreadyExists(path)),
    remove: () => Effect.void,
    rename: () => Effect.void,
    read: (path) =>
      path === "/file" ? Stream.make(bytes) : Stream.fail(FileSystemError.notFound(path)),
    write: (_path, data) => Effect.sync(() => void written.push(data)),
  });

const againstHandlers = <A, E>(
  program: (client: Client) => Effect.Effect<A, E>,
  written: Array<Uint8Array> = [],
): Promise<A> =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(fileSystemRpc);

        return yield* program(client);
      }),
    ).pipe(Effect.provide(handlerLayer.pipe(Layer.provide(hostLayer(written))))),
  );

const againstClient = <A, E>(
  program: Effect.Effect<A, E, FileSystemEnv.FileSystemEnv>,
  client: Client,
): Promise<A> =>
  Effect.runPromise(
    program.pipe(Effect.provide(rpcFileSystem.pipe(Layer.provide(Layer.succeed(Client, client))))),
  );

type Failure = FileSystemError | RpcClientErrorModule.RpcClientError;

type FakeStat = (input: { readonly path: string }) => Effect.Effect<Info, Failure>;

type FakeWrite = (input: {
  readonly path: string;
  readonly data: Uint8Array;
}) => Effect.Effect<void>;

const clientOf = (stat: FakeStat, write: FakeWrite = () => Effect.void): Client =>
  ({
    stat,
    readDirectory: () => Effect.succeed<ReadonlyArray<Entry>>([]),
    createFile: () => Effect.void,
    makeDirectory: () => Effect.void,
    remove: () => Effect.void,
    rename: () => Effect.void,
    read: () => Stream.make(bytes),
    write,
  }) as unknown as Client;

test("a handler answers with the error the caller knows", async () => {
  const failure = await againstHandlers((client) =>
    client.stat({ path: "/nope" }).pipe(Effect.flip),
  );

  expect(failure).toBeInstanceOf(FileSystemError);
  expect(failure.reason._tag).toBe("FileSystemNotFound");
  expect(failure.message).toBe("No such file or directory: '/nope'");
});

test("a caller still matches the reason once the error crossed the boundary", async () => {
  const path = await againstHandlers((client) =>
    client
      .stat({ path: "/nope" })
      .pipe(
        Effect.catchReason("FileSystemError", "FileSystemNotFound", (reason) =>
          Effect.succeed(reason.path),
        ),
      ),
  ).catch((error: FileSystemError) => error.message);

  expect(path).toBe("/nope");
});

test("every call of the group answers over the boundary", async () => {
  const written: Array<Uint8Array> = [];

  const answer = await againstHandlers(
    (client) =>
      Effect.gen(function* () {
        const info = yield* client.stat({ path: "/file" });
        const chunks = yield* client.read({ path: "/file" }).pipe(Stream.runCollect);
        const entries = yield* client.readDirectory({ path: "/" });

        yield* client.write({ path: "/file", data: new Uint8Array([7, 8]) });

        return { info, chunks: chunks.map((chunk) => [...chunk]), entries };
      }),
    written,
  );

  expect(answer.info).toEqual({ type: "file", size: 3, modifiedAt: Option.none() });
  expect(answer.chunks).toEqual([[...bytes]]);
  expect(answer.entries).toEqual([{ name: "file", type: "file" }]);
  expect(written.map((chunk) => [...chunk])).toEqual([[7, 8]]);
});

test("file creation preserves exclusive access and creation modes over RPC", async () => {
  const host = await FileSystemEnv.FileSystemEnv.pipe(
    Effect.provide(FileSystemEnv.layerMemory),
    Effect.runPromise,
  );

  const makeDirectory = vi.spyOn(host, "makeDirectory");
  const createFile = vi.spyOn(host, "createFile");

  const client = Layer.effect(Client, RpcTest.makeClient(fileSystemRpc)).pipe(
    Layer.provide(handlerLayer),
    Layer.provide(Layer.succeed(FileSystemEnv.FileSystemEnv, host)),
  );

  const failure = await Effect.gen(function* () {
    const fs = yield* FileSystemEnv.FileSystemEnv;

    yield* fs.makeDirectory("/tmp/private", { recursive: true, mode: 0o700 });
    yield* fs.createFile("/tmp/private/file", { mode: 0o600 });

    return yield* fs.createFile("/tmp/private/file").pipe(Effect.flip);
  }).pipe(Effect.provide(rpcFileSystem.pipe(Layer.provide(client))), Effect.runPromise);

  expect(failure.reason._tag).toBe("FileSystemAlreadyExists");
  expect(makeDirectory).toHaveBeenCalledWith("/tmp/private", { recursive: true, mode: 0o700 });
  expect(createFile).toHaveBeenCalledWith("/tmp/private/file", { mode: 0o600 });
});

test("the client layer reports a reason as the error the caller knows", async () => {
  const failure = await againstClient(
    FileSystemEnv.FileSystemEnv.use((fileSystem) => fileSystem.stat("/nope")).pipe(Effect.flip),
    clientOf(() => Effect.fail(FileSystemError.notFound("/nope"))),
  );

  expect(failure.reason._tag).toBe("FileSystemNotFound");
  expect(failure.message).toBe("No such file or directory: '/nope'");
});

test("a failure to reach the host stays apart from a file system failure", async () => {
  const failure = new RpcClientErrorModule.RpcClientError({
    reason: new RpcClientErrorModule.RpcClientDefect({
      message: "socket closed",
      cause: undefined,
    }),
  });

  const error = await againstClient(
    FileSystemEnv.FileSystemEnv.use((fileSystem) => fileSystem.stat("/nope")).pipe(Effect.flip),
    clientOf(() => Effect.fail(failure)),
  );

  expect(error.reason).toBeInstanceOf(FileSystemUnavailable);
  expect(error.message).toContain("RpcClientDefect: socket closed");
});

test("a write carries the whole file in one request", async () => {
  const sent: Array<Uint8Array> = [];

  await againstClient(
    FileSystemEnv.FileSystemEnv.use((fileSystem) => fileSystem.write("/file", bytes)),
    clientOf(
      () => Effect.fail(FileSystemError.notFound("/nope")),
      ({ data }) => Effect.sync(() => void sent.push(data)),
    ),
  );

  expect(sent.map((chunk) => [...chunk])).toEqual([[...bytes]]);
});

test("the error keeps its reason and message through the wire codec", () => {
  const codec = Schema.toCodecJson(FileSystemError);
  const error = FileSystemError.failed("/file", new Error("boom"));

  const decoded = Schema.decodeSync(codec)(Schema.encodeSync(codec)(error));

  expect(decoded._tag).toBe("FileSystemError");
  expect(decoded.reason._tag).toBe("FileSystemFailed");
  expect(decoded.message).toBe("File system failed on '/file': Error: boom");
});
