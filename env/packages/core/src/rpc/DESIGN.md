# Remote process environments

`RpcEnv.layer(url)` provides `CommandEnv`, `ShellEnv`, `ProcessEnv` and `PtyEnv`
with their existing interfaces. Callers supply only the daemon's WebSocket origin.

```ts
import { CommandEnv, ShellEnv } from "@trajs/env";
import { RpcEnv } from "@trajs/env/rpc";
import { Effect } from "effect";

const remote = RpcEnv.layer("ws://localhost:8484");

const program = Effect.gen(function* () {
  const command = yield* CommandEnv.run({ program: "pwd" });
  const shell = yield* ShellEnv.run({ script: "echo $HOME" });
  return { command, shell };
}).pipe(Effect.provide(remote));
```

Provide `remote` once around the application. Each `spawn` or `open` runs in
its own session scope. The layer owns the shared control connection and
derives both WebSocket routes from the same origin, preserving `ws` or `wss`.

The transport below is proposed. Until it is wired up, both `run` methods and
`spawn` report `ProcessUnavailable`. PTY `open` reports `PtyUnavailable`.

## WebSocket routes

One HTTP listener accepts both upgrades. The root route `/` serves one Effect
RPC connection per client layer using schema binary serialization. One-shot
commands and shell scripts return their output and exit status in the RPC
response. Only `process.spawn` and `pty.open` need a ticket and a separate
data WebSocket at `/socket` on the same port.

```mermaid
flowchart LR
    C["RpcEnv.layer"] <-->|"/ · shared control WebSocket"| R
    C <-->|"/socket · one WebSocket per session"| S
    subgraph rpcd
        R -->|"Runs once"| O["Command or shell script"]
        R["RpcServer"] -->|"Owns and controls"| H["Process or PTY"]
        S["Data socket handler"] <-->|"Streams bytes"| H
        S -->|"Register socket"| T["Pending sockets"]
        R -->|"Claim by ticket"| T
    end
```

Use the same merged group on the client and server. Prefix each group before
merging so that `run`, `exit`, `cancel` and `close` identify the correct service.

```ts
const rpc = RpcCommandEnv.commandRpc
  .prefix("command.")
  .merge(
    RpcShellEnv.shellRpc.prefix("shell."),
    RpcProcessEnv.processRpc.prefix("process."),
    RpcPtyEnv.ptyRpc.prefix("pty."),
  );
```

| Service | Control methods                                                    | Data streams          |
| ------- | ------------------------------------------------------------------ | --------------------- |
| Command | `command.run`                                                      | None                  |
| Shell   | `shell.run`                                                        | None                  |
| Process | `process.spawn`, `process.exit`, `process.cancel`, `process.close` | stdin, stdout, stderr |
| PTY     | `pty.open`, `pty.resize`, `pty.exit`, `pty.cancel`, `pty.close`    | input, output         |

## Process and PTY session ownership

1. Open the data socket first. The server issues a short-lived, unpredictable, single-use ticket. Close unclaimed sockets when their tickets expire.
2. Pass the ticket to `spawn` or `open`. Atomically claim the live socket before starting the command. Release it on failure. Never replay a start request.
3. Return a session ID unique across daemon restarts. The control connection owns the session. Reconnecting invalidates old handles.

Both routes share the daemon's pending socket registry. Keep process and PTY
handles private to their respective handlers. Check ownership against the
calling control connection on every handle lookup.

The session scope calls `process.close` or `pty.close` on release. When the
control connection drops, release its sessions in both handlers. If a data
socket fails, release only its session. Cleanup is idempotent.

## Stream semantics

Run the host input sink once per session. Remove per-chunk RPC calls.

```ts
Stream.fromQueue(input).pipe(Stream.run(process.stdin));
```

- Send stdin EOF after the last byte on the same socket. Acknowledge completion or failure once the host sink finishes. Ending PTY input leaves the terminal open.
- Give stdout and stderr independent, bounded byte windows. A stalled reader must not block the other stream or completion messages.
- Each output stream reports its own EOF or error. `exit` reports process status independently. Keep unread output available until the session closes.
