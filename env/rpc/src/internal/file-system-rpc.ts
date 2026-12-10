import { Schema } from "effect";
import { Rpc, RpcGroup, RpcSchema } from "effect/rpc";

import { fileSystemRpcError } from "#/internal/file-system-rpc-error.ts";

const entryType = Schema.Literals(["file", "directory"]);

const entry = Schema.Struct({
  name: Schema.String,
  type: entryType,
});

const info = Schema.Struct({
  type: entryType,
  size: Schema.Finite,
  modifiedAt: Schema.Option(Schema.Date),
});

const pathPayload = Schema.Struct({ path: Schema.String });

const directoryPayload = Schema.Struct({
  path: Schema.String,
  recursive: Schema.optional(Schema.Boolean),
});

const renamePayload = Schema.Struct({ from: Schema.String, to: Schema.String });

const writePayload = Schema.Struct({
  path: Schema.String,
  data: Schema.Uint8Array,
});

const entries = Schema.Array(entry);

export const fileSystemRpc: RpcGroup.RpcGroup<
  | Rpc.Rpc<"stat", typeof pathPayload, typeof info, typeof fileSystemRpcError>
  | Rpc.Rpc<"readDirectory", typeof pathPayload, typeof entries, typeof fileSystemRpcError>
  | Rpc.Rpc<"makeDirectory", typeof directoryPayload, Schema.Void, typeof fileSystemRpcError>
  | Rpc.Rpc<"remove", typeof directoryPayload, Schema.Void, typeof fileSystemRpcError>
  | Rpc.Rpc<"rename", typeof renamePayload, Schema.Void, typeof fileSystemRpcError>
  | Rpc.Rpc<
      "read",
      typeof pathPayload,
      RpcSchema.Stream<typeof Schema.Uint8Array, typeof fileSystemRpcError>,
      Schema.Never
    >
  | Rpc.Rpc<"write", typeof writePayload, Schema.Void, typeof fileSystemRpcError>
> = RpcGroup.make(
  Rpc.make("stat", { payload: pathPayload, success: info, error: fileSystemRpcError }),
  Rpc.make("readDirectory", {
    payload: pathPayload,
    success: entries,
    error: fileSystemRpcError,
  }),
  Rpc.make("makeDirectory", { payload: directoryPayload, error: fileSystemRpcError }),
  Rpc.make("remove", { payload: directoryPayload, error: fileSystemRpcError }),
  Rpc.make("rename", { payload: renamePayload, error: fileSystemRpcError }),
  Rpc.make("read", {
    payload: pathPayload,
    success: Schema.Uint8Array,
    error: fileSystemRpcError,
    stream: true,
  }),
  Rpc.make("write", { payload: writePayload, error: fileSystemRpcError }),
);
