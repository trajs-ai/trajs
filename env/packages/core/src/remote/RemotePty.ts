import { Cause, Context, Effect, Layer, Schema, type Scope } from "effect";
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { mapRpcError } from "#/internal/remoteError.ts";
import * as Sessions from "#/internal/sessions.ts";
import * as Stdio from "#/internal/stdio.ts";
import { Command, ExitStatus } from "#/ProcessTypes.ts";
import {
  PtyError,
  PtyEnv,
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

const validSize = Schema.is(TerminalSize);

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

type Handlers = Rpc.ToHandler<RpcGroup.Rpcs<typeof ptyRpc>>;

export const handlerLayer: Layer.Layer<Handlers | RemoteSocket.Pty, never, PtyEnv> =
  Layer.effectContext(
    Effect.gen(function* () {
      const pty = yield* PtyEnv;

      const sessions = Sessions.make<Handle, PtyError>(
        PtyError.unavailable("open", "Invalid or expired ticket"),
        (method) => PtyError.failed(method, "Invalid terminal handle"),
        (cause) => PtyError.failed("close", Cause.squash(cause)),
      );

      const handlers = yield* ptyRpc.toHandlers({
        open: Effect.fnUntraced(function* ({ ticket, command }) {
          const { id } = yield* sessions.claim(
            ticket,
            () => pty.open(command),
            (handle) => Stdio.connectPty(handle, command.program),
          );

          return { id };
        }),
        resize: ({ id, size }) =>
          sessions.get("resize", { id }).pipe(Effect.flatMap((handle) => handle.resize(size))),
        exit: (id) => sessions.observe("exit", id, (handle) => handle.exit),
        cancel: (id) => sessions.get("cancel", id).pipe(Effect.flatMap((handle) => handle.cancel)),
        close: sessions.close,
      });

      return handlers.pipe(Context.add(RemoteSocket.Pty, sessions));
    }),
  );

export const serverLayer: Layer.Layer<RemoteSocket.Pty, never, PtyEnv | RpcServer.Protocol> =
  RpcServer.layer(ptyRpc).pipe(Layer.provideMerge(handlerLayer));

export const clientLayer: Layer.Layer<Client, never, RpcClient.Protocol> = Layer.effect(
  Client,
  RpcClient.make(ptyRpc),
);

export const layer: Layer.Layer<RemotePty, never, Client | RemoteSocket.Client> = Layer.effect(
  RemotePty,
  Effect.gen(function* () {
    const client = yield* Client;
    const sockets = yield* RemoteSocket.Client;

    const open = Effect.fnUntraced(function* (command: PtyCommand) {
      const { program } = command;
      const invalidSize = () => PtyError.failed(program, "Invalid terminal size");

      if (command.size !== undefined && !validSize(command.size)) return yield* invalidSize();

      const failed = (cause: RpcClientError | PtyError) =>
        cause instanceof PtyError ? cause : PtyError.failed(program, cause);

      const acquire = Effect.gen(function* () {
        const connection = yield* sockets.pty.pipe(
          Effect.mapError((cause) => PtyError.unavailable(program, cause)),
        );

        const { id } = yield* client
          .open({ ticket: connection.ticket, command })
          .pipe(mapRpcError(failed));

        const io = yield* Stdio.ptyClient(connection, failed);

        return { id, io };
      });

      const { id, io, close } = yield* Sessions.acquire(acquire, (id) =>
        client.close(id).pipe(mapRpcError(failed)),
      );

      return {
        ...io,
        close,
        resize: (size: Size) =>
          validSize(size)
            ? client.resize({ id, size }).pipe(mapRpcError(failed))
            : Effect.fail(invalidSize()),
        exit: client.exit({ id }).pipe(mapRpcError(failed)),
        cancel: client.cancel({ id }).pipe(mapRpcError(failed)),
      };
    });

    return RemotePty.of({ open });
  }),
);
