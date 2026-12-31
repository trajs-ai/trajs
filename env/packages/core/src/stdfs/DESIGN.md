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

## What stdfs borrows from NFSv4

### Use one server process per session

`ProcessEnv.spawn` gives one client private stdio pipes to a dedicated server.
The client owns that process for one session. Even over stdio, a shared server
would need to distinguish owners. Resuming after a restart would require state
recovery. Other processes can still change the underlying files.

| NFSv4 mechanism                         | stdfs decision                                       | Why                                                       |
| --------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| Client identity and session negotiation | Establish the session at spawn.                      | The pipes connect exactly one client and one server.      |
| Coordination across clients             | Order cursor operations within each handle.          | Only fibers in this session can share that handle.        |
| Filehandles and open stateids           | Use one session-local ID per open.                   | Two opens of one file have independent cursors.           |
| Lease renewal and expiry                | Release scoped resources on scope exit or stdin EOF. | No other client waits for this session's state to expire. |
| Byte-range locks and share reservations | Leave them out of the protocol.                      | Effect's `FileSystem` exposes neither.                    |
| Cache coherence and delegations         | Keep no client data or metadata cache across calls.  | A change can precede its watch event.                     |
| Request replay and duplicate detection  | Never replay a call after losing the session.        | Repeating an append can duplicate bytes.                  |
| State recovery after restart            | Invalidate all handles on session loss.              | Each spawn starts a fresh session.                        |
| Migration and multi-server access       | Leave storage routing to the host.                   | One host `FileSystem` resolves all paths.                 |

### Resolve paths on the server

Send the path unchanged in one call. If `mount` is a symlink, simplifying
`mount/../private` to `private` can select a different file. The host resolves
each component, so the client can omit NFS `LOOKUP` sequences.

### Delegate exclusive creation to the host

Pass `open(path, { flag: "wx" })` directly to the host. A client-side `exists`
check followed by `open` with `"w"` can truncate a file created between calls.

### Keep one handle per open

NFS distinguishes the file object (filehandle) from its open state (stateid).
stdfs needs only a session-local ID for each host `File`. Two opens of the
same file have independent cursors. Keep using the original handle after a
rename because the old path can name a replacement.

```ts
Effect.gen(function* () {
  const file = yield* fs.open(a, { flag: "r+" });
  yield* fs.rename(a, b);
  yield* fs.writeFileString(a, "replacement");
  yield* file.truncate(1); // Truncates b. The replacement at a stays intact.
}).pipe(Effect.scoped);
```

### Keep the cursor on the server

Let the host `File` track its cursor. Append writes leave it unchanged, so
the client cannot infer its position from byte counts alone. Effect's `seek`
moves the cursor. NFSv4.2 `SEEK` locates data or holes.

### Serialize cursor operations per handle

Outside append mode, `truncate` can move the cursor back and redirect the
rest of a `writeAll`. Serialize cursor operations and `truncate` across the
whole logical write. Positioned reads can overlap. Writes from other handles
or processes can still interleave.

### Bound each transfer

Bound the entire encoded batch. Two 8 MiB elements in one RPC frame exceed
the default 16 MiB limit once encoded. Preserve short counts from `read` and
`write`. A positive short read alone cannot establish EOF. `writeAll` resumes
at the first unwritten byte and fails with `WriteZero` on zero progress.

### Copy on the server

One host `FileSystem` resolves both paths. Delegating `copy` and `copyFile`
keeps file data off the RPC channel, as in NFSv4.2 intra-server `COPY`.

### Leave durability to the host

`write` reports bytes accepted by the host. For durability, `sync` waits for
prior writes on that handle and then for host sync. This covers the flush
role of NFS `COMMIT`. NFS write verifiers help clients detect when to resend
unstable writes. stdfs discards session state on restart and never resends.

### Tie resource lifetime to scopes

Closing a scope releases its open files and scoped temporary resources.
Plain `makeTempFile` and `makeTempDirectory` register no such cleanup.
Cancelling an `open` releases even a late result and leaves the session usable.

On stdin EOF, the server interrupts watches and waits for session finalizers.
A crash can skip cleanup and leave temporary paths behind. The server grants
no cross-client locks or delegations that would need to expire under a lease.

### Skip client caching and delegations

Another process can change a file before the client receives a `watch` event.
Query the host on each `stat`. The extra round trip avoids stale client data.
Without a data or metadata cache across calls, stdfs needs no delegation recalls.

### Never replay an unacknowledged call

Process exit can precede delivery of a reply buffered on stdout. Drain stdout
before failing pending calls on exit. On connection loss, report `NotSent`
only if the call could not have reached the server. Otherwise an unanswered
call has outcome `Unknown`. Retrying an append could duplicate bytes. With
no automatic replay, stdfs needs no NFS reply cache.
