import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { PtyError } from "#/PtyEnv.ts";
import { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";

const fd = Schema.Natural.check(Schema.isLessThanOrEqualTo(65535));

const data = Schema.Uint8Array.check(Schema.isMaxLength(1024 * 1024));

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
