# Process and PTY sessions

The proposed `rpcd` transport keeps the `ProcessEnv` and `PtyEnv` interfaces unchanged.
Effect RPC and a separate Effect `SocketServer` run in the same daemon scope.

```mermaid
flowchart LR
    C["Client"] <-->|"WebSocket RPC"| R
    C <-->|"One WebSocket per session"| S
    subgraph rpcd
        R["RpcServer"] -->|"Owns and controls"| H["Process or PTY"]
        S["SocketServer"] <-->|"Streams bytes"| H
        S -->|"Register socket"| T["Pending sockets"]
        R -->|"Claim by ticket"| T
    end
```

| Plane   | Process                            | PTY                                         |
| ------- | ---------------------------------- | ------------------------------------------- |
| Control | `spawn`, `exit`, `cancel`, `close` | `open`, `resize`, `exit`, `cancel`, `close` |
| Data    | stdin, stdout, stderr              | input, output                               |

## Binding and ownership

1. Open the data socket first. The server issues a short-lived, unpredictable, single-use ticket. Close unclaimed sockets when their tickets expire.
2. Pass the ticket to `spawn` or `open`. Atomically claim the live socket before starting the command. Release it on failure. Never replay a start request.
3. Return a session ID unique across daemon restarts. The control connection owns the session. Reconnecting invalidates old handles.

Share only the pending socket registry outside `HttpRouter.serve`. Keep handles private
to each RPC group because separate protocols can assign the same client ID.

The client scope calls `close` on release. When the control connection drops, release
all its sessions. If a data socket fails, release only its session. Cleanup is idempotent.

## Stream semantics

Run the host input sink once per session. Remove per-chunk RPC calls.

```ts
Stream.fromQueue(input).pipe(Stream.run(process.stdin));
```

- Send stdin EOF after the last byte on the same socket. Acknowledge completion or failure once the host sink finishes. Ending PTY input leaves the terminal open.
- Give stdout and stderr independent, bounded byte windows. A stalled reader must not block the other stream or completion messages.
- Each output stream reports its own EOF or error. `exit` reports process status independently. Keep unread output available until the session closes.
