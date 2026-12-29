import { Context, Effect, Layer, Schema } from "effect";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import * as Handles from "#/internal/rpc/handles.ts";
import { errorOf } from "#/internal/rpc/object-storage-wire.ts";
import { ObjectStorageError } from "#/ObjectStorageEnv.ts";
import { ObjectStorageWriteEnv, type ObjectWriter } from "#/ObjectStorageWriteEnv.ts";

export const objectStorageWriteRpc = RpcGroup.make(
  Rpc.make("open", {
    payload: { key: Schema.String },
    success: Handles.Id,
    error: ObjectStorageError,
  }),
  Rpc.make("write", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: ObjectStorageError,
  }),
  Rpc.make("close", { payload: Handles.Id, error: ObjectStorageError }),
  Rpc.make("release", { payload: Handles.Id, error: ObjectStorageError }),
);

export const { handlerLayer, serverLayer } = Handles.make<ObjectWriter, ObjectStorageError>((id) =>
  ObjectStorageError.failed(id, "No such writer"),
)(objectStorageWriteRpc, ObjectStorageWriteEnv, (host, handles) => ({
  open: ({ key }, { client }) => handles.open(client, host.open(key)),
  write: ({ id, data }, { client }) =>
    handles.get(client, id).pipe(Effect.flatMap((writer) => writer.write(data))),
  close: ({ id }, { client }) =>
    handles.get(client, id).pipe(
      Effect.flatMap((writer) => writer.close),
      Effect.ensuring(handles.close(client, id)),
    ),
  release: ({ id }, { client }) => handles.close(client, id),
}));

export type Client = RpcClient.FromGroup<typeof objectStorageWriteRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client>(
  "@trajs/env/rpc/RpcObjectStorageWriteEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(objectStorageWriteRpc),
);

export const layer: Layer.Layer<ObjectStorageWriteEnv, never, Client> = Layer.effect(
  ObjectStorageWriteEnv,
  Client.useSync((client) => ({
    open: Effect.fnUntraced(function* (key) {
      const failed = errorOf(key);

      const { id } = yield* Effect.acquireRelease(
        client.open({ key }).pipe(Effect.mapError(failed)),
        ({ id }) => client.release({ id }).pipe(Effect.ignore),
      );

      const close = yield* client.close({ id }).pipe(Effect.mapError(failed), Effect.cached);

      return {
        write: (data) => client.write({ id, data }).pipe(Effect.mapError(failed)),
        close,
      };
    }),
  })),
);
