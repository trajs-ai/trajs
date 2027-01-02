import { Context, Effect, Layer, type Redacted, Schema, type Scope } from "effect";
import { Socket } from "effect/socket";

const UUID = Schema.String.check(Schema.isUUID(4));

export type Ticket = Redacted.Redacted<string>;

export const Ticket = Schema.RedactedFromValue(UUID).annotate({
  identifier: "RemoteSocket.Ticket",
}) satisfies Schema.Codec<Ticket, string>;

export const Id = Schema.Struct({
  id: Schema.RedactedFromValue(UUID),
});

export interface Connection {
  readonly ticket: Ticket;
  readonly reader: Socket.Reader;
  readonly writer: Socket.Writer;
}

export interface Client {
  readonly stdio: Effect.Effect<Connection, Socket.SocketError, Scope.Scope>;
  readonly pty: Effect.Effect<Connection, Socket.SocketError, Scope.Scope>;
}

export const Client = Context.Service<Client, Client>("@trajs/env/remote/RemoteSocket/Client");

const handshake = Schema.decodeUnknownEffect(Schema.Tuple([Ticket]));

const connect = Effect.fnUntraced(function* (url: string) {
  const socket = yield* Socket.makeWebSocket(url);
  const reader = yield* socket.reader;

  const [ticket] = yield* reader.pull.pipe(
    Effect.flatMap(handshake),
    Effect.catchTag(
      "SchemaError",
      () =>
        new Socket.SocketError({
          reason: new Socket.SocketReadError({ cause: "Invalid socket ticket" }),
        }),
    ),
  );

  return { ticket, reader, writer: yield* socket.writer };
});

export const clientLayer = (
  origin: string,
): Layer.Layer<Client, never, Socket.WebSocketConstructor> =>
  Layer.effect(
    Client,
    Effect.gen(function* () {
      const make = yield* Socket.WebSocketConstructor;
      const base = origin.replace(/^http/, "ws").replace(/\/+$/, "");

      const open = (path: string) =>
        connect(base + path).pipe(Effect.provideService(Socket.WebSocketConstructor, make));

      return { stdio: open("/stdio"), pty: open("/pty") };
    }),
  );

export interface Server {
  readonly accept: (socket: Socket.Socket) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;
}

export class Stdio extends Context.Service<Stdio, Server>()(
  "@trajs/env/remote/RemoteSocket/Stdio",
) {}

export class Pty extends Context.Service<Pty, Server>()("@trajs/env/remote/RemoteSocket/Pty") {}
