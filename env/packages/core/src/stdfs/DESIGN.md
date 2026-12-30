# StdFileSystem over Effect RPC

[`@trajs/env/stdfs/StdFileSystem`](./StdFileSystem.ts) defines the service and
two layer contracts.

- `ClientLayer` takes a `Command` and provides `StdFileSystem`. It requires
  [`ProcessEnv`](../ProcessEnv.ts) and calls `spawn` once per layer scope.
  One `ProcessHandle` connects one RPC client to one file server.
- `ServerLayer` requires the host's Effect `FileSystem` and `Stdio`. It runs
  the handlers for that session.

## Protocol

Share one `RpcGroup` and its schemas between `RpcClient.make(group)` and
`RpcServer.layer(group)`. Effect RPC handles framing, request IDs, concurrent
dispatch, stream acknowledgements and interruption.

```ts
import { Layer, Schedule } from "effect";
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc";

const binary = RpcSerialization.layerSchemaBinary();

const clientProtocol = RpcClient.layerProtocolSocket({
  retryPolicy: Schedule.recurs(0),
}).pipe(Layer.provide(binary));

const serverProtocol = RpcServer.layerProtocolStdio({
  onStdinEnd: "interrupt",
}).pipe(Layer.provide(binary));
```

- **Client.** Build one `Socket` with `Socket.fromTransformStream`. Pass
  `Stream.toReadableStreamEffect(handle.stdout)` as `readable` and a byte
  `TransformStream`'s writable side as `writable`. Wrap its readable side with
  `Stream.fromReadableStream` and run `Stream.run(handle.stdin)` once per
  session. Supervise that fiber and drain `handle.stderr` independently.
- **Server.** Provide the group's handlers and platform `Stdio`. Launch the
  server with `Layer.launch` so the fiber that creates the protocol stays alive.
  Set `Logger.LogToStderr` to `true` to keep stdout exclusive to RPC.
- **Encoding.** Use `Schema.Uint8Array`, `Schema.BigInt`, `Schema.ByteSize`,
  `Schema.Date` and `Schema.Option` for file data and metadata. SchemaBinary's
  default 16 MiB limit applies to the entire encoded frame. Bound both element
  size and batch size. Each `streamBufferSize` slot holds one element.

## Operation mapping

| Operation                                | RPC and ownership                                                                                                           |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Path operations                          | Unary calls. Resolve paths, enforce permissions and perform recursive operations and copies on the server.                  |
| `open`, scoped temp creation             | Unary acquisition. The caller's scope releases the resource by ID.                                                          |
| `File` operations                        | Unary calls on the open instance. Share one bounded read RPC between `read` and `readAlloc`.                                |
| `stream`, `readFile`, directory listings | Use `stream: true` with bounded batches. Assemble only results whose public type requires the whole value.                  |
| `sink`, `writeFile`                      | Open once, await bounded writes in order, then release. Open even for empty input so the flag takes effect.                 |
| `watch`                                  | Use `stream: true`. The RPC scope owns the watcher. Send `Ready` after registration, then events. Invoke `onReady` locally. |

`stream: true` streams the response. For uploads, implement `writeAll` over
unary `write` calls. Continue from the actual count and fail with `WriteZero`
on zero progress with bytes remaining. Serialize cursor operations per handle
across the entire logical write. Positioned reads can overlap. `sync` waits
for prior writes and host sync.

Convert text on the client. Derive `exists` from `access`, catching only
`NotFound`. Evaluate `glob` locally over `readDirectoryEntries`, `stat` and
`readLink` because filters can contain functions. Preserve `StdFileSystemError`
throughout. Effect's `FileSystem.make` fixes the error channel to `PlatformError`.

## Scope and shutdown

An RPC handler's scope closes when its request finishes. Allocate a child of
the server session scope for each open file and scoped temporary resource.
Register client cleanup under a fresh resource ID before acquisition. Make
release idempotent, reject new uses with `BadResource`, and close late results
if interruption races acquisition. Stream interruption already cancels its RPC.

Stop accepting calls before closing the socket writer. Let the stdin sink
finish while stdout and stderr drain. The server interrupts active watches on
EOF and waits for finalizers. This path skips `onDisconnect`, so the session
scope owns cleanup. Observe `handle.exit` separately from stdout EOF to deliver
buffered replies. Reserve `handle.cancel` for terminating the whole process.

## Errors

- Decode declared filesystem failures back into `PlatformError`, preserving
  the reason, method, path or descriptor, syscall and description.
- Preserve the original `ProcessError`, `ExitStatus`, `SocketError` or transport
  `RpcClientError` in `StdFileSystemConnectionError`. Use `NotSent` only if no
  part of the call could have reached the server. Otherwise use `Unknown`.
- Map malformed or incompatible RPC data to `StdFileSystemProtocolError`,
  including codec defects. Preserve caller interruption as interruption.

Use `connect` for startup errors. Session loss invalidates every handle.
Never reconnect or replay a call. A lost reply can follow a successful write.
