import { Context, Effect, Layer, Schema } from "effect";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { type File, FileHandleEnv } from "#/FileHandleEnv.ts";
import { FileSystemError } from "#/FileSystemError.ts";
import { errorOf } from "#/internal/rpc/file-system-wire.ts";
import * as Handles from "#/internal/rpc/handles.ts";

const Access = Schema.Literals(["read", "write", "append", "readWrite"]);

const SeekMode = Schema.Literals(["start", "current"]);

export const fileHandleRpc = RpcGroup.make(
  Rpc.make("open", {
    payload: { path: Schema.String, access: Schema.optional(Access) },
    success: Handles.Id,
    error: FileSystemError,
  }),
  Rpc.make("write", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: FileSystemError,
  }),
  Rpc.make("seek", {
    payload: { id: Schema.String, offset: Schema.Finite, from: SeekMode },
    error: FileSystemError,
  }),
  Rpc.make("read", {
    payload: { id: Schema.String, size: Schema.Finite },
    success: Schema.Option(Schema.Uint8Array),
    error: FileSystemError,
  }),
  Rpc.make("truncate", {
    payload: { id: Schema.String, length: Schema.optional(Schema.Finite) },
    error: FileSystemError,
  }),
  Rpc.make("close", { payload: Handles.Id, error: FileSystemError }),
);

export const { handlerLayer, serverLayer } = Handles.make<File, FileSystemError>((id) =>
  FileSystemError.failed(id, `No such handle: '${id}'`),
)(fileHandleRpc, FileHandleEnv, (host, handles) => ({
  open: ({ path, access }, { client }) => handles.open(client, host.open(path, { access })),
  write: ({ id, data }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((file) => file.write(data))),
  seek: ({ id, offset, from }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((file) => file.seek(offset, from))),
  read: ({ id, size }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((file) => file.read(size))),
  truncate: ({ id, length }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((file) => file.truncate(length))),
  close: ({ id }, { client }) => handles.close(client, id),
}));

export type Client = RpcClient.FromGroup<typeof fileHandleRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcFileHandleEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(fileHandleRpc),
);

export const layer: Layer.Layer<FileHandleEnv, never, Client> = Layer.effect(
  FileHandleEnv,
  Client.useSync((client) => ({
    open: Effect.fnUntraced(function* (path, options) {
      const failed = errorOf(path);

      const { id } = yield* Effect.acquireRelease(
        client.open({ path, access: options?.access }).pipe(Effect.mapError(failed)),
        ({ id }) => client.close({ id }).pipe(Effect.ignore),
      );

      return {
        seek: (offset, from) => client.seek({ id, offset, from }).pipe(Effect.mapError(failed)),
        read: (size) => client.read({ id, size }).pipe(Effect.mapError(failed)),
        write: (data) => client.write({ id, data }).pipe(Effect.mapError(failed)),
        truncate: (length) => client.truncate({ id, length }).pipe(Effect.mapError(failed)),
      };
    }),
  })),
);
