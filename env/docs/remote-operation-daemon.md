# Remote-operation daemon

| Provider | In-sandbox daemon     | Covers filesystem | Covers processes | Reachable from outside           |
| -------- | --------------------- | ----------------- | ---------------- | -------------------------------- |
| Boat     | Yes ("boat agent")    | Yes               | Yes              | Not documented                   |
| E2B      | Yes (envd)            | Yes               | Yes              | Yes (port 49983)                 |
| Daytona  | Yes (Toolbox)         | Yes               | Yes              | Yes (toolbox proxy URL)          |
| Modal    | Not documented        | Yes (SDK / API)   | Yes (SDK / API)  | Yes (SDK / API)                  |
| Archil   | Yes (unnamed "agent") | Yes               | Yes              | Yes (process API over WebSocket) |
| AgentENV | Yes (envd)            | Yes               | Yes              | Yes (port 49983)                 |

## Boat

- The docs state that commands, files and processes need "the boat agent inside the sandbox"; when it does not answer, those calls fail with `504 sandbox_unresponsive`.
- Filesystem and process operations go through the REST API: `POST /sandboxes/{sandboxId}/commands`, `GET` / `PUT /sandboxes/{sandboxId}/files`, and the process calls.
- The agent is not documented as an addressable port, protocol, or separate endpoint.
- SSH access uses sshd inside the sandbox; the desktop tools use a separate `cua-driver` systemd user service.

## E2B

- `envd` runs inside the sandbox and serves the Sandbox API; it listens on port `49983` by default, and `E2b-Sandbox-Port` selects the port.
- Requests go to the shared sandbox host `https://sandbox.e2b.app` with `E2b-Sandbox-Id` and `E2b-Sandbox-Port` headers.
- Documented surface: `/health`, `/metrics`, `/envs`, `/files`, the `filesystem.Filesystem/*` service (ListDir, Stat, MakeDir, Move, Remove, watchers), and the `process.Process/*` service (Start, Connect, List, SendInput, SendSignal, CloseStdin, StreamInput, Update).
- Secure sandboxes require `envdAccessToken` sent as `X-Access-Token`.

## Daytona

- Toolbox is "the Daytona daemon inside the sandbox that serves file, Git, and process requests".
- Base URL is `{toolboxProxyUrl}/{sandboxId}`, authenticated with `Authorization: Bearer YOUR_API_KEY`.
- Documented groups: Info, Env, Processes (exec, PTY, code), Sessions, Files, Git, Ports, System, Volumes, Docker, Computer Use.

## Modal

- Modal's public docs do not document an in-sandbox daemon, its name, or a port.
- `exec` and filesystem access are exposed through the SDK/API: `sb.exec(...)`, `sb.filesystem.*`.
- The client libraries route those calls through a `TaskCommandRouter` gRPC service, with a URL and JWT from `GetCommandRouterAccess`, separate from the main API gateway; its RPCs include `TaskExecStart`, `TaskExecStdioRead`, `TaskExecWait`, `TaskMountDirectory`, `TaskSnapshotFilesystem`, `TaskSnapshotMemory`.

## Archil

- `POST /api/sandboxes/{sid}/connections` returns a short-lived WebSocket URL "used by the sandbox process API".
- The docs refer to "agent-owned processes" that stay available for reattachment after resume, but do not name the agent or give its port.
- Process surface: `exec`, `run` (streaming output, stdin, kill, `disconnect`, reconnect with `attach` by process ID and cursor offset).
- SSH, `scp`, `rsync` and port forwarding go through the CLI's `ssh-proxy`, which "relays the session over the sandbox's process API".

## AgentENV

- `envd` runs inside the VM and handles command execution, file operations, and health reporting.
- It listens on port `49983`; a secure sandbox requires `envdAccessToken` sent as `X-Access-Token`.
- Client traffic reaches it through the reverse proxy (`/proxy`, routing headers, or sandbox proxy domains).
