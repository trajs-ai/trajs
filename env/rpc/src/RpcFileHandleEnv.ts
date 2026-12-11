import * as FileHandleEnv from "@trajs/env/FileHandleEnv";
import { FileSystemError } from "@trajs/env/FileSystemError";
import { Context, Effect, Exit, Layer, Match, Schema, Scope } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

const Access = Schema.Literals(["read", "write", "readWrite"]);

const SeekMode = Schema.Literals(["start", "current"]);

const FileId = Schema.Struct({ id: Schema.String });

const openPayload = Schema.Struct({
  path: Schema.String,
  access: Schema.optional(Access),
});

const writePayload = Schema.Struct({
  id: Schema.String,
  data: Schema.Uint8Array,
});

const seekPayload = Schema.Struct({
  id: Schema.String,
  offset: Schema.Finite,
  from: SeekMode,
});

const readPayload = Schema.Struct({ id: Schema.String, size: Schema.Finite });

const truncatePayload = Schema.Struct({
  id: Schema.String,
  length: Schema.optional(Schema.Finite),
});

// A file outlives the request that opened it and holds a cursor, so opening
// answers an id and every later call names that id.
export const fileHandleRpc = RpcGroup.make(
  Rpc.make("open", { payload: openPayload, success: FileId, error: FileSystemError }),
  Rpc.make("write", { payload: writePayload, error: FileSystemError }),
  Rpc.make("seek", { payload: seekPayload, error: FileSystemError }),
  Rpc.make("read", {
    payload: readPayload,
    success: Schema.Option(Schema.Uint8Array),
    error: FileSystemError,
  }),
  Rpc.make("truncate", { payload: truncatePayload, error: FileSystemError }),
  Rpc.make("close", { payload: FileId, error: FileSystemError }),
);

interface Opened {
  readonly scope: Scope.Closeable;
  readonly file: FileHandleEnv.File;
}

// The handlers answer for a file that outlives the request that opened it, so
// the layer keeps one scope per handle and closes it when the client does.
export const handlerLayer = fileHandleRpc.toLayer(
  Effect.gen(function* () {
    const fileHandle = yield* FileHandleEnv.FileHandle;
    const opened = new Map<string, Opened>();
    let next = 0;

    const fileOf = (id: string): Effect.Effect<FileHandleEnv.File, FileSystemError> => {
      const entry = opened.get(id);

      if (entry !== undefined) {
        return Effect.succeed(entry.file);
      }

      return Effect.fail(FileSystemError.failed(id, `No such handle: '${id}'`));
    };

    yield* Effect.addFinalizer(() =>
      Effect.forEach(opened.values(), (entry) => Scope.close(entry.scope, Exit.void), {
        discard: true,
      }),
    );

    return {
      open: ({ path, access }) =>
        Effect.gen(function* () {
          const scope = yield* Scope.make();

          const file = yield* fileHandle
            .open(path, { access })
            .pipe(Effect.provideService(Scope.Scope, scope));

          const id = String(next++);

          opened.set(id, { scope, file });

          return { id };
        }),
      write: ({ id, data }) => fileOf(id).pipe(Effect.flatMap((file) => file.write(data))),
      seek: ({ id, offset, from }) =>
        fileOf(id).pipe(Effect.flatMap((file) => file.seek(offset, from))),
      read: ({ id, size }) => fileOf(id).pipe(Effect.flatMap((file) => file.read(size))),
      truncate: ({ id, length }) =>
        fileOf(id).pipe(Effect.flatMap((file) => file.truncate(length))),
      close: ({ id }) =>
        Effect.gen(function* () {
          const entry = opened.get(id);

          if (entry !== undefined) {
            opened.delete(id);
            yield* Scope.close(entry.scope, Exit.void);
          }
        }),
    };
  }),
);

export const serverLayer: Layer.Layer<never, never, FileHandleEnv.FileHandle | RpcServer.Protocol> =
  RpcServer.layer(fileHandleRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof fileHandleRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env-rpc/FileHandleRpcClient",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileHandleRpc),
);

// A failure before the handler answers means the host is unreachable, which stays
// distinct from a file system reason.
const errorOf =
  (path: string) =>
  (error: FileSystemError | RpcClientError): FileSystemError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => FileSystemError.unavailable(path, failure)),
      Match.orElse((error) => error),
    );

export const layer: Layer.Layer<FileHandleEnv.FileHandle, never, Client> = Layer.effect(
  FileHandleEnv.FileHandle,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      open: (path, options) =>
        Effect.gen(function* () {
          const failed = errorOf(path);

          const { id } = yield* client
            .open({ path, access: options?.access })
            .pipe(Effect.mapError(failed));

          // The server keeps the handle until the caller's scope ends.
          yield* Effect.addFinalizer(() => client.close({ id }).pipe(Effect.ignore));

          return {
            seek: (offset, from) => client.seek({ id, offset, from }).pipe(Effect.mapError(failed)),
            read: (size) => client.read({ id, size }).pipe(Effect.mapError(failed)),
            write: (data) => client.write({ id, data }).pipe(Effect.mapError(failed)),
            truncate: (length) => client.truncate({ id, length }).pipe(Effect.mapError(failed)),
          };
        }),
    };
  }),
);
