import type { Duration, Effect, Scope } from "effect";
import type { Socket } from "effect/socket";

import * as internal from "#/internal/yamux.ts";

export interface Options {
  readonly maxInboundStreams?: number | undefined;
  readonly maxOutboundStreams?: number | undefined;
  readonly keepAliveInterval?: Duration.Input | false | undefined;
}

export interface Session {
  readonly open: Effect.Effect<Socket.Socket, Socket.SocketError, Scope.Scope>;
  readonly accept: Effect.Effect<Socket.Socket, Socket.SocketError, Scope.Scope>;
  readonly ping: Effect.Effect<Duration.Duration, Socket.SocketError>;
  readonly close: Effect.Effect<void, Socket.SocketError>;
}

export const client: (
  socket: Socket.Socket,
  options?: Options,
) => Effect.Effect<Session, Socket.SocketError, Scope.Scope> = internal.make("client");

export const server: (
  socket: Socket.Socket,
  options?: Options,
) => Effect.Effect<Session, Socket.SocketError, Scope.Scope> = internal.make("server");
