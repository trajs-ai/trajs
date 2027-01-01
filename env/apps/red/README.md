# `@trajs/env` Remote Environment Daemon (`red`)

The RPC layers are interface stubs. The planned daemon listens on `127.0.0.1:8484` by default. Keep it on a trusted network.
There is no caller authentication. Route HTTP and WebSocket traffic to the same instance.

| Method | Path       | Protocol                         |
| ------ | ---------- | -------------------------------- |
| POST   | `/fs`      | File system RPC                  |
| POST   | `/process` | Process control RPC              |
| GET    | `/stdio`   | Process data RPC over WebSocket  |
| POST   | `/pty`     | Terminal control RPC             |
| GET    | `/pty`     | Terminal data RPC over WebSocket |

Each data connection sends a single-use ticket valid for 30 seconds. Pass it to
`spawn` or `open` before using the same socket for SchemaBinary RPC. A lost
connection closes the session. Never log tickets or handle IDs.

In `~/.config/trajs/red.toml`, `forceKillAfter` sets the default termination grace
period in milliseconds (5000 by default). An explicit command setting takes precedence.
