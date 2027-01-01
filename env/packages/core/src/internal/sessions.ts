import type { Effect, Scope } from "effect";
import type { Socket } from "effect/socket";

import type * as RemoteSocket from "#/remote/RemoteSocket.ts";

type Id = typeof RemoteSocket.Id.Type;

type Run = (
  reader: Socket.Reader,
  writer: Socket.Writer,
) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;

export interface Sessions<A, E> extends RemoteSocket.Server {
  readonly claim: (
    ticket: RemoteSocket.Ticket,
    open: Effect.Effect<A, E, Scope.Scope>,
    connect: (handle: A) => Run,
  ) => Effect.Effect<Id & { readonly handle: A }, E>;

  readonly get: (method: string, id: Id) => Effect.Effect<A, E>;

  readonly close: (id: Id) => Effect.Effect<void, E>;
}
