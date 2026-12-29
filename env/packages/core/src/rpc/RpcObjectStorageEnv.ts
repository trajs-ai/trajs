import { Bytes } from "@trajs/bytes";
import { ByteSize, Context, Effect, Layer, Schema, Stream } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { errorOf } from "#/internal/rpc/object-storage-wire.ts";
import { ObjectStorageEnv, ObjectStorageError } from "#/ObjectStorageEnv.ts";

const Info = Schema.Struct({
  size: Schema.ByteSize,
  modifiedAt: Schema.Date,
});

const Entry = Schema.Struct({ key: Schema.String, ...Info.fields });

const keyPayload = Schema.Struct({ key: Schema.String });

const readPayload = Schema.Struct({
  key: Schema.String,
  offset: Schema.ByteSize,
  bytesToRead: Schema.optional(Schema.ByteSize),
  chunkSize: Schema.optional(Schema.ByteSize),
});

const maxChunkSize = ByteSize.mebibytes(1);

export const objectStorageRpc = RpcGroup.make(
  Rpc.make("stat", { payload: keyPayload, success: Info, error: ObjectStorageError }),
  Rpc.make("list", {
    payload: { prefix: Schema.optional(Schema.String) },
    success: Entry,
    error: ObjectStorageError,
    stream: true,
  }),
  Rpc.make("get", { payload: keyPayload, success: Schema.ByteSize, error: ObjectStorageError }),
  Rpc.make("read", {
    payload: readPayload,
    success: Schema.Uint8Array,
    error: ObjectStorageError,
    stream: true,
  }),
  Rpc.make("write", {
    payload: { key: Schema.String, data: Schema.Uint8Array },
    error: ObjectStorageError,
  }),
  Rpc.make("remove", { payload: keyPayload, error: ObjectStorageError }),
);

export const handlerLayer = objectStorageRpc.toLayer(
  Effect.gen(function* () {
    const host = yield* ObjectStorageEnv;

    return {
      stat: ({ key }) => host.stat(key),
      list: ({ prefix }) => host.list({ prefix }),
      get: ({ key }) => host.get(key).pipe(Effect.flatMap((source) => source.length)),
      read: ({ key, offset, bytesToRead, chunkSize }) =>
        host.get(key).pipe(
          Effect.map((source) =>
            source.stream({
              offset,
              bytesToRead,
              chunkSize:
                chunkSize === undefined ? undefined : ByteSize.min(chunkSize, maxChunkSize),
            }),
          ),
          Stream.unwrap,
        ),
      write: ({ key, data }) => host.write(key, data),
      remove: ({ key }) => host.remove(key),
    };
  }),
);

export const serverLayer: Layer.Layer<never, never, ObjectStorageEnv | RpcServer.Protocol> =
  RpcServer.layer(objectStorageRpc).pipe(Layer.provide(handlerLayer));

export type Client = RpcClient.FromGroup<typeof objectStorageRpc, RpcClientError>;

export const Client: Context.Service<Client, Client> = Context.Service<Client, Client>()(
  "@trajs/env/rpc/RpcObjectStorageEnv",
);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(objectStorageRpc),
);

const bytesOf = (
  client: Client,
  key: string,
  size: ByteSize.ByteSize,
): Bytes.Bytes<ObjectStorageError> => {
  const stream = ({ offset, bytesToRead, chunkSize }: Bytes.StreamOptions = {}) =>
    client
      .read({
        key,
        offset: offset === undefined ? ByteSize.zero : ByteSize.fromInputUnsafe(offset),
        bytesToRead: bytesToRead === undefined ? undefined : ByteSize.fromInputUnsafe(bytesToRead),
        chunkSize: chunkSize === undefined ? undefined : ByteSize.fromInputUnsafe(chunkSize),
      })
      .pipe(Stream.mapError(errorOf(key)));

  const source = Bytes.make({
    length: Effect.succeed(size),
    read: (buffer, options) =>
      buffer.length === 0
        ? Effect.succeed(0)
        : stream({
            offset: options?.position,
            bytesToRead: buffer.length,
            chunkSize: buffer.length,
          }).pipe(
            Stream.runFold(
              () => 0,
              (written, chunk) => {
                buffer.set(chunk, written);

                return written + chunk.length;
              },
            ),
          ),
  });

  return { ...source, stream };
};

export const layer: Layer.Layer<ObjectStorageEnv, never, Client> = Layer.effect(
  ObjectStorageEnv,
  Effect.gen(function* () {
    const client = yield* Client;

    return {
      stat: (key) => client.stat({ key }).pipe(Effect.mapError(errorOf(key))),
      list: (options) =>
        client
          .list({ prefix: options?.prefix })
          .pipe(Stream.mapError(errorOf(options?.prefix ?? ""))),
      get: (key) =>
        client.get({ key }).pipe(
          Effect.mapError(errorOf(key)),
          Effect.map((size) => bytesOf(client, key, size)),
        ),
      write: (key, data) => client.write({ key, data }).pipe(Effect.mapError(errorOf(key))),
      remove: (key) => client.remove({ key }).pipe(Effect.mapError(errorOf(key))),
    };
  }),
);
