# Sandbox snapshot research

## Summary

| Provider | Has snapshot | Can create warm snapshot (includes memory) | Can fork |
| --- | --- | --- | --- |
| Boat | Yes | No | Yes |
| E2B | Yes | Yes | Yes |
| Daytona | Yes | Yes (full snapshot / hot snapshot) | Yes |
| Modal | Yes | Yes (Alpha) | Yes |
| Archil | Yes | Yes (pause) | Yes |
| AgentENV | Yes | Yes | Yes |

## Remote-operation daemon

| Provider | In-sandbox daemon | Covers filesystem | Covers processes | Reachable from outside |
| --- | --- | --- | --- | --- |
| Boat | Yes ("boat agent") | Yes | Yes | Not documented |
| E2B | Yes (envd) | Yes | Yes | Yes (port 49983) |
| Daytona | Yes (Toolbox) | Yes | Yes | Yes (toolbox proxy URL) |
| Modal | Not documented | Yes (SDK / API) | Yes (SDK / API) | Yes (SDK / API) |
| Archil | Yes (unnamed "agent") | Yes | Yes | Yes (process API over WebSocket) |
| AgentENV | Yes (envd) | Yes | Yes | Yes (port 49983) |

### Boat

- The docs state that commands, files and processes need "the boat agent inside the sandbox"; when it does not answer, those calls fail with `504 sandbox_unresponsive`.
- Filesystem and process operations go through the REST API: `POST /sandboxes/{sandboxId}/commands`, `GET` / `PUT /sandboxes/{sandboxId}/files`, and the process calls.
- The agent is not documented as an addressable port, protocol, or separate endpoint.
- SSH access uses sshd inside the sandbox; the desktop tools use a separate `cua-driver` systemd user service.

### E2B

- `envd` runs inside the sandbox and serves the Sandbox API; it listens on port `49983` by default, and `E2b-Sandbox-Port` selects the port.
- Requests go to the shared sandbox host `https://sandbox.e2b.app` with `E2b-Sandbox-Id` and `E2b-Sandbox-Port` headers.
- Documented surface: `/health`, `/metrics`, `/envs`, `/files`, the `filesystem.Filesystem/*` service (ListDir, Stat, MakeDir, Move, Remove, watchers), and the `process.Process/*` service (Start, Connect, List, SendInput, SendSignal, CloseStdin, StreamInput, Update).
- Secure sandboxes require `envdAccessToken` sent as `X-Access-Token`.

### Daytona

- Toolbox is "the Daytona daemon inside the sandbox that serves file, Git, and process requests".
- Base URL is `{toolboxProxyUrl}/{sandboxId}`, authenticated with `Authorization: Bearer YOUR_API_KEY`.
- Documented groups: Info, Env, Processes (exec, PTY, code), Sessions, Files, Git, Ports, System, Volumes, Docker, Computer Use.

### Modal

- Modal's public docs do not document an in-sandbox daemon, its name, or a port.
- `exec` and filesystem access are exposed through the SDK/API: `sb.exec(...)`, `sb.filesystem.*`.
- The client libraries route those calls through a `TaskCommandRouter` gRPC service, with a URL and JWT from `GetCommandRouterAccess`, separate from the main API gateway; its RPCs include `TaskExecStart`, `TaskExecStdioRead`, `TaskExecWait`, `TaskMountDirectory`, `TaskSnapshotFilesystem`, `TaskSnapshotMemory`.

### Archil

- `POST /api/sandboxes/{sid}/connections` returns a short-lived WebSocket URL "used by the sandbox process API".
- The docs refer to "agent-owned processes" that stay available for reattachment after resume, but do not name the agent or give its port.
- Process surface: `exec`, `run` (streaming output, stdin, kill, `disconnect`, reconnect with `attach` by process ID and cursor offset).
- SSH, `scp`, `rsync` and port forwarding go through the CLI's `ssh-proxy`, which "relays the session over the sandbox's process API".

### AgentENV

- `envd` runs inside the VM and handles command execution, file operations, and health reporting.
- It listens on port `49983`; a secure sandbox requires `envdAccessToken` sent as `X-Access-Token`.
- Client traffic reaches it through the reverse proxy (`/proxy`, routing headers, or sandbox proxy domains).

## Facts

### Boat

- A snapshot saves only the disk, not memory or running processes.
- Automatic snapshots: every minute while running and once at stop; only the newest one is kept.
- Saved snapshot: `boat snapshot <id> <name>` saves it under a name with no scheduled expiry.
- Fork: `boat fork <id>` creates a new sandbox from the newest snapshot; the source sandbox does not change. A fork copies the disk only, not memory.
- A resume within 10 minutes of a stop usually gets the same machine back with memory and processes still there (not from the snapshot); later resumes are like a reboot.

### E2B

- Snapshots save both filesystem and memory by default; `mode: 'filesystem'` saves the filesystem only.
- Fork: `POST /sandboxes/{sandboxID}/fork` snapshots the source in place and creates new sandboxes with the files, processes and memory; `count` up to 20.
- During snapshot and fork the source sandbox briefly pauses and resumes automatically, dropping active connections.

### Daytona

- Three kinds of snapshots: image capture (filesystem only), full snapshot (memory + disk), checkpoint (GPU).
- Full snapshot supports Linux only; Windows / macOS support image capture only.
- Container sandboxes save only the filesystem (cold snapshot); VM sandboxes save files and memory (hot snapshot).
- Fork: copies the sandbox's disk and memory into a new sandbox; Linux copies memory by default, Windows always copies memory, macOS never copies memory; only persistent sandboxes can fork.
- Warm pool: keeps a configured number of pre-created running sandboxes built from a snapshot.

### Modal

- Three kinds of snapshots: filesystem snapshot, directory snapshot, memory snapshot.
- Memory snapshots save memory and filesystem, and restored processes are still running; status is Alpha.
- Memory snapshot limits: expire after 7 days; the sandbox terminates when snapshotted; not available for GPUs; cannot run while an exec is in progress.
- Fork: no separate fork API; create multiple sandboxes from the same snapshot (`Sandbox.create(image=snapshot)`, memory snapshots via `_experimental_from_snapshot()`).

### Archil

- Checkpoint: a named, immutable snapshot of the disk filesystem, excluding memory; median about 13 ms.
- Branch: a writable copy-on-write disk copy forked from a checkpoint; median about 33 ms.
- Pause: `POST /api/sandboxes/{sid}/pause` saves CPU and memory state and stops the VM; `/resume` restores that memory (one-to-one, not a reusable snapshot).
- Fork: `POST /api/sandboxes/{sid}/fork`; forks from running or paused sources inherit the source's CPU, memory and disk state, while forks from stopped sources cold-boot from disk.
- Sandboxes with additional disk mounts must be stopped before forking; only the root disk is branched.

### AgentENV

- A snapshot saves VM state and memory, the root filesystem, attached drives / volumes, and CPU / memory / disk settings plus environment variables; memory and filesystem snapshots are incremental and documented as completing within 100 ms.
- Snapshots come as local or distributed: a running sandbox can `aenv snapshot create <sandbox-id>`, and a local snapshot can be promoted to distributed via `POST /snapshots/{snapshotID}/promote`.
- Warm start: sandboxes started from a template or snapshot restore the committed state; a new sandbox started from a snapshot inherits the processes and memory state.
- Pause: stores a single-use continuation that resumes on its node, not guaranteed to survive host power loss or a kernel crash.
- Fork: `POST /sandboxes/<sandbox-id>/fork`, `count` 1–100; the source briefly pauses then returns to Running, and children inherit filesystem, memory, network policy, security mode and CPU/memory/disk configuration; forks run on the same node.
