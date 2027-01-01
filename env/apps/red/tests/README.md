# red end-to-end contracts

Run `vp test env/apps/red/tests` from the repository root. To exercise a single
contract, use a name filter such as `vp test env/apps/red/tests -t "two HTTP closes"`.
The tests use a POSIX host with a PTY, shell utilities and named pipes.

Each case starts the CLI in its own temporary directory on an ephemeral
loopback port. The fixture drains the logs and waits for the advertised URL.
A failure before that announcement tells us only that startup failed.

## Evidence for each design requirement

| Design section           | Evidence                                                                                                                                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §§1–4 Remote execution   | Files move between the filesystem, process and terminal APIs. A native child reports its PID, cwd, environment and arguments. A pipeline owns its target descriptor while an explicit client sink receives stderr.                                                     |
| §5 Session ownership     | Competing claims produce one handle and one execution marker. Ticket rejection must be a domain error. After disconnect, the test waits independently for native termination and handle invalidation.                                                                  |
| §§6–7 Wire compatibility | Independently declared Effect RPC groups use the original ticket socket to read and write both stdio and PTY through SchemaBinary.                                                                                                                                     |
| §7 Flow control          | While one stdout reader is suspended, stdin and stderr exchange a reply and a second session transfers 32 MiB. The first socket must still have data outstanding. This finite probe cannot establish a general memory bound.                                           |
| §8 Lifetime              | A FIFO delays descendant output until after leader exit. Cancellation waits for server receipt and an aborted HTTP response. Two separate close requests overlap while the child holds cleanup open. Closing also releases pending reads, writes and exit observation. |
| §9 Execution uncertainty | A rejected upgrade sends no HTTP command. After a real spawn or write, the test withholds the reply and checks the file side effect and request count for replay.                                                                                                      |
| §10 Remote draining      | Each test decodes RPC chunks on its own connection. Only the final pipeline result may cross the socket. The exit-code helper must transfer zero output bytes.                                                                                                         |

## Observing the boundary

`observe.ts` subscribes to Node HTTP diagnostics in the CLI process. Only tagged
requests create receipt and response markers. They contain no payloads, tickets
or handle IDs. `termination.ts` records SIGTERM and waits for an explicit release.
The concurrent close case permits a graceful exit. The scope case withholds
release to exercise the daemon's termination policy.

The WebSocket probe counts decoded payload bytes independently of framing.
For acknowledgement loss it intercepts the matching write response. The test
waits for a native file append before disconnecting, then checks for `Unknown`,
one write and one connection.
