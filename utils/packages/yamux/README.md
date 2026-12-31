# @trajs/yamux

Multiplex a connected Effect `Socket` into independent, full-duplex byte streams.
Both peers can open streams. Use `Yamux.client` on the dialing side and
`Yamux.server` on the accepting side. Complete any transport security or protocol
negotiation before handing the socket to Yamux.

```ts
import { Yamux } from "@trajs/yamux";
import { Effect } from "effect";
import { Socket } from "effect/socket";

const example = (left: Socket.Socket, right: Socket.Socket) =>
  Effect.gen(function* () {
    const client = yield* Yamux.client(left);
    const server = yield* Yamux.server(right);

    const first = yield* client.open;
    const second = yield* client.open;
    const incoming = yield* server.accept;
    const outgoing = yield* server.accept;

    const request = yield* first.writer;
    const read = yield* Socket.readerBytes(incoming);
    const reply = yield* outgoing.writer;
    const pull = yield* Socket.readerString(second);

    yield* request.write("hello");
    yield* reply.writeAll(yield* read);
    return yield* pull;
  }).pipe(Effect.scoped);
```

Pass the two ends of a connected socket pair to `example`. This echoes one
batch across two streams. A pull may span several writes or return part of one
write. Use application framing for messages.

- Each execution of `open` or `accept` acquires a logical socket in the current
  scope. Acquire its reader once. Releasing the writer sends FIN and keeps
  the read side open. Releasing a reader or logical socket with an unfinished
  inbound stream resets that stream.
- A remote FIN ends the reader with `SocketCloseError` code 1000 after buffered
  bytes drain. A reset uses code 1006. Both surface through `SocketError`.
- Each stream grants 256 KiB of receive credit. Pulling at least half a window
  returns the consumed credit. A stalled stream only blocks its own writes.
- Both constructors accept an optional second argument, as in
  `Yamux.client(socket, { maxInboundStreams: 32 })`.
  `maxInboundStreams` and `maxOutboundStreams` default to 1,000 each.
  `ping` measures round-trip time as an Effect `Duration`. Set
  `keepAliveInterval` to a duration or `false` to disable the 30-second default.
- `close` sends GoAway and closes the transport scope. The session scope does
  this automatically on exit. A session owns one physical connection.
