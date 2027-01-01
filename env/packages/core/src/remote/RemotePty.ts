import { Context, Effect, Layer, Schema, type Scope } from "effect";
import { Rpc, type RpcClient, RpcGroup, type RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { Command, ExitStatus } from "#/ProcessTypes.ts";
import {
  PtyError,
  type PtyEnv,
  type PtyHandle as Handle,
  type Command as PtyCommand,
  type Size,
} from "#/PtyEnv.ts";
import * as RemoteSocket from "#/remote/RemoteSocket.ts";

export interface PtyHandle extends Handle {
  readonly close: Effect.Effect<void, PtyError>;
}

export interface RemotePty {
  readonly open: (command: PtyCommand) => Effect.Effect<PtyHandle, PtyError, Scope.Scope>;
}

export const RemotePty = Context.Service<RemotePty, RemotePty>("@trajs/env/remote/RemotePty");

const Dimension = Schema.Natural.check(Schema.isGreaterThan(0));

const TerminalSize = Schema.Struct({
  columns: Dimension,
  rows: Dimension,
}) satisfies Schema.Codec<Size>;

const Id = RemoteSocket.Id;

export const ptyRpc = RpcGroup.make(
  Rpc.make("open", {
    payload: {
      ticket: RemoteSocket.Ticket,
      command: Schema.Struct({ ...Command.fields, size: Schema.optional(TerminalSize) }),
    },
    success: Id,
    error: PtyError,
  }),
  Rpc.make("resize", { payload: { ...Id.fields, size: TerminalSize }, error: PtyError }),
  Rpc.make("exit", { payload: Id, success: ExitStatus, error: PtyError }),
  Rpc.make("cancel", { payload: Id, error: PtyError }),
  Rpc.make("close", { payload: Id, error: PtyError }),
);

export type Client = RpcClient.FromGroup<typeof ptyRpc, RpcClientError>;

export const Client = Context.Service<Client, Client>("@trajs/env/remote/RemotePty/Client");

const notImplemented = Effect.die(new Error("RemotePty is not implemented"));

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof ptyRpc>>;

export const handlerLayer: Layer.Layer<Handlers | RemoteSocket.Pty, never, PtyEnv> =
  Layer.effectContext(notImplemented);

export const serverLayer: Layer.Layer<RemoteSocket.Pty, never, PtyEnv | RpcServer.Protocol> =
  Layer.effect(RemoteSocket.Pty, notImplemented);

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  notImplemented,
);

export const layer: Layer.Layer<RemotePty, never, Client | RemoteSocket.Client> = Layer.effect(
  RemotePty,
  notImplemented,
);
