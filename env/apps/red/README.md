# `@trajs/env` Remote Environment Daemon (`red`)

Run `vpx ./src/bin.ts` from this directory to start red on `127.0.0.1:8484` by default.
Keep it on a trusted network.
There is no caller authentication. Route HTTP and WebSocket traffic to the same instance.

| Method | Path       | Protocol                         |
| ------ | ---------- | -------------------------------- |
| POST   | `/process` | Process control RPC              |
| GET    | `/stdio`   | Process data RPC over WebSocket  |
| POST   | `/pty`     | Terminal control RPC             |
| GET    | `/pty`     | Terminal data RPC over WebSocket |

The file system RPC is still under development. This listener serves process and terminal sessions.

Each data connection sends a single-use ticket valid for 30 seconds. Pass it to
`spawn` or `open` before using the same socket for SchemaBinary RPC. A lost
connection closes the session. Never log tickets or handle IDs.

In `~/.config/trajs/red.toml`, `forceKillAfter` sets the termination grace period
in milliseconds (5000 by default). Use a finite, nonnegative value. A process
command can override the default. On POSIX, red also uses this period before
sending `SIGKILL` to a terminal process that ignores hangup.

## Run a pipeline

This client uses the global WebSocket constructor and fetch. The pipeline runs on
the daemon. Only the sorted output travels back to the client.

```ts
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { ChildProcess } from "effect/process";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

const origin = "http://127.0.0.1:8484";
const http = RpcClient.layerProtocolHttp({ url: origin + "/process" }).pipe(
  Layer.provide([FetchHttpClient.layer, RpcSerialization.layerSchemaBinary()]),
);

const layer = Remote.layer.pipe(
  Layer.provide([
    Remote.clientLayer.pipe(Layer.provide(http)),
    RemoteSocket.clientLayer(origin).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
  ]),
);

const lines = Effect.gen(function* () {
  const remote = yield* Remote.RemoteChildProcessSpawner;
  const command = ChildProcess.make("printf", ["two\none\n"]).pipe(
    ChildProcess.pipeTo(ChildProcess.make("sort")),
  );

  return yield* remote.lines(command);
});

console.log(await Effect.runPromise(lines.pipe(Effect.provide(layer))));
```

Use `spawn` inside a scope to interact with a process. With
`stdin: { stream: "pipe", endOnDone: false }`, each write leaves stdin open
until `endStdin`. Read output through EOF even if `exitStatus` has already returned.
Explicit `close` waits for the daemon to release the session and reports cleanup
errors. Leaving the scope or interrupting `close` disconnects the data socket,
which triggers cleanup on red.

The output helpers drain unused pipes on red, including additional output
descriptors. For `exitCode`, red stops reading at process exit even if a
descendant keeps a pipe open. The client waits for any configured Sink to
finish processing buffered output. Text helpers decode stdout and stderr
separately before merging them with `includeStderr: true`.

A failed connection before spawn reports `NotSent`. A lost reply reports `Unknown`.
The client never retries a spawn or write automatically.
