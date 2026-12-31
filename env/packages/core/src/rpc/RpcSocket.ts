import { Context, Effect, Layer, type Redacted, Schema, type Scope } from "effect";
import { Socket, SocketServer } from "effect/socket";

import type { ProcessHandle } from "#/ProcessEnv.ts";
import type { PtyHandle } from "#/PtyEnv.ts";

export type Ticket = Redacted.Redacted<string>;

type TicketEncoded = string;

export const Ticket: Schema.RedactedFromValue<Schema.NonEmptyString> = Schema.RedactedFromValue(
  Schema.NonEmptyString,
) satisfies Schema.Codec<Ticket, TicketEncoded>;

export type Process = Pick<ProcessHandle, "stdin" | "stdout" | "stderr">;

export type Pty = Pick<PtyHandle, "input" | "output">;

export interface Client {
  readonly process: Effect.Effect<
    Process & { readonly ticket: Ticket },
    Socket.SocketError,
    Scope.Scope
  >;

  readonly pty: Effect.Effect<Pty & { readonly ticket: Ticket }, Socket.SocketError, Scope.Scope>;
}

export const Client = Context.Service<Client, Client>("@trajs/env/rpc/RpcSocket/Client");

export interface Connection {
  readonly process: (process: Process) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;

  readonly pty: (terminal: Pty) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;
}

export interface Server {
  readonly accept: (socket: Socket.Socket) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;

  readonly claim: (
    ticket: Ticket,
    onDisconnect: Effect.Effect<void>,
  ) => Effect.Effect<Connection, Socket.SocketError, Scope.Scope>;
}

export const Server = Context.Service<Server, Server>("@trajs/env/rpc/RpcSocket/Server");

export const serve: Effect.Effect<
  never,
  SocketServer.SocketServerError,
  Server | SocketServer.SocketServer
> = Effect.gen(function* () {
  const server = yield* Server;
  const sockets = yield* SocketServer.SocketServer;

  return yield* sockets.run((socket) => server.accept(socket).pipe(Effect.scoped));
});

const unavailable = Effect.fail(
  new Socket.SocketError({
    reason: new Socket.SocketOpenError({
      kind: "Unknown",
      cause: "RPC socket transport is not implemented",
    }),
  }),
);

export const clientLayer: (
  url: string,
) => Layer.Layer<Client, never, Socket.WebSocketConstructor> = () =>
  Layer.succeed(Client, { process: unavailable, pty: unavailable });

export const serverLayer: Layer.Layer<Server> = Layer.succeed(Server, {
  accept: () => unavailable,
  claim: () => unavailable,
});
