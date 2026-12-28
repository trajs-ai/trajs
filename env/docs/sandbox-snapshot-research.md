# Sandbox snapshot research

## Summary

| Provider | Has snapshot | Can create warm snapshot (includes memory) | Can fork |
| -------- | ------------ | ------------------------------------------ | -------- |
| Boat     | Yes          | No                                         | Yes      |
| E2B      | Yes          | Yes                                        | Yes      |
| Daytona  | Yes          | Yes (full snapshot / hot snapshot)         | Yes      |
| Modal    | Yes          | Yes (Alpha)                                | Yes      |
| Archil   | Yes          | Yes (pause)                                | Yes      |
| AgentENV | Yes          | Yes                                        | Yes      |

Archil's pause captures memory but is a one-to-one resume, not a reusable snapshot.

## Snapshot creation

Snapshot creation from a sandbox is not a uniform action across providers.

| Provider | Snapshot content                                                                                             | Kinds / creation                                                                                                           | Source sandbox impact                                                                            | Config kept                                                                          | Limits                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Boat     | Disk only, no memory or processes                                                                            | Automatic snapshots every minute while running and once at stop, newest only; named `boat snapshot <id> <name>`, no expiry | Not documented                                                                                   | Saved snapshot keeps network policy; `ufw` / `iptables` rules are not kept           | No warm snapshot                                                                                                   |
| E2B      | Filesystem + memory by default; `mode: 'filesystem'` disk only                                               | Snapshot; `fork` snapshots the source in place                                                                             | Briefly pauses and resumes automatically, dropping active connections                            | Not documented                                                                       | No GPU; fork `count` up to 20                                                                                      |
| Daytona  | image capture (filesystem only); full snapshot (memory + disk); checkpoint (GPU)                             | Three kinds; container cold snapshot / VM hot snapshot                                                                     | Not documented                                                                                   | `cpu`, `mem` and `disk` recorded and inherited                                       | Full snapshot Linux only; Windows / macOS image capture only; GPU sandboxes not persistent                         |
| Modal    | filesystem, directory, memory (memory + filesystem)                                                          | Three kinds; no separate fork API, multiple sandboxes can be created from one snapshot                                     | Memory snapshot terminates the source; cannot run while an exec is in progress                   | Not documented                                                                       | Memory snapshot Alpha and expires after 7 days; no GPU                                                             |
| Archil   | Checkpoint: disk only, named, immutable; pause records CPU + memory but is one-to-one                        | checkpoint (~13 ms), branch (~33 ms), pause, fork                                                                          | Checkpoint not documented; fork from running / paused source inherits CPU, memory and disk state | Checkpoint is disk only; fork inherits the source's shape                            | No reusable memory snapshot; additional disk mounts must be stopped before forking; only the root disk is branched |
| AgentENV | VM state + memory, rootfs, attached drives / volumes, CPU / memory / disk settings and environment variables | `aenv snapshot create <sandbox-id>` from a running sandbox; local or distributed, local can be promoted                    | Incremental, documented within 100 ms; source impact not documented                              | CPU, memory, disk and environment variables; warm start inherits and cannot override | Pause is single-use and node-bound; fork `count` 1–100 and children run on the same node                           |

### Key differences

- **Content depth**: disk-only (Boat; E2B `filesystem`; Daytona image capture; Modal filesystem / directory; Archil checkpoint), disk + memory reusable warm snapshot (E2B default; Daytona full snapshot; Modal memory snapshot; AgentENV), and no reusable memory snapshot (Boat; Archil, whose pause is a one-to-one continuation).
- **Kinds and entry points**: Daytona separates image capture, full snapshot and GPU checkpoint; Modal separates filesystem, directory and memory snapshots; E2B uses `mode`; Boat separates automatic and named snapshots; Archil separates checkpoint, branch, pause and fork; AgentENV separates local and distributed snapshots.
- **Source impact**: E2B pauses the source during snapshot and fork and drops active connections; Modal memory snapshots terminate the source and cannot run during an exec; AgentENV documents incremental snapshots within 100 ms; Boat, Daytona and Archil checkpoint do not document source impact.
- **Config kept**: Daytona records CPU / memory / disk; AgentENV also saves environment variables; Boat saved snapshots keep network policy but not in-sandbox `ufw` / `iptables` rules; E2B derives resources from templates; Modal and Archil do not document resource capture.
- **Lifecycle and reuse**: Modal memory snapshots expire after 7 days; Boat auto snapshots keep only the newest and named snapshots have no expiry; Archil checkpoints are named and immutable with CoW branches; AgentENV has local snapshots that can be promoted to distributed; Daytona can keep a warm pool built from a snapshot; Modal creates multiple sandboxes from one snapshot.
- **Hard constraints**: Daytona full snapshots are Linux only, Windows / macOS support image capture only, container sandboxes only save the filesystem (cold snapshot) and VM sandboxes save files and memory (hot snapshot); Daytona GPU only uses checkpoint and GPU sandboxes are not persistent; Modal memory snapshots are Alpha and unavailable for GPUs; E2B has no GPU; Archil requires additional mounts to be stopped before forking and branches only the root disk.

### Related actions that are not snapshots

- **Pause**: Archil pauses CPU and memory for a one-to-one `/resume`, not a reusable snapshot; AgentENV pause stores a single-use continuation on its node, not guaranteed to survive host power loss or a kernel crash.
- **Fork**: E2B `fork` snapshots the source in place and creates new sandboxes with files, processes and memory (`count` up to 20); AgentENV `fork` briefly pauses the source and creates children with filesystem, memory, network policy, security mode and CPU / memory / disk configuration on the same node (`count` 1–100); Archil forks from running or paused sources inherit CPU, memory and disk state while forks from stopped sources cold-boot from disk; Daytona fork copies disk and memory with OS-dependent memory behavior and requires a persistent sandbox; Boat forks from the newest disk snapshot.
- **Branch**: Archil `branch` is a writable CoW disk copy from a checkpoint, not a snapshot.

### Abstraction implications

Cross-provider snapshot APIs need capability flags for:

- `preserves_memory`: whether memory and running processes are included.
- `snapshot_kind`: disk, memory, directory, GPU checkpoint and provider-specific distinctions.
- `source_impact`: pause, termination, or exclusion of concurrent exec.
- `captured_resources`: whether CPU, memory, disk, environment variables and network policy are captured.
- `expiry` / `reusability`: whether a snapshot expires, is immutable, or can restore multiple sandboxes.
- `sharing_scope`: local vs distributed, same-node requirement and promotion.
- `constraints`: OS, GPU, container vs VM, additional mounts, fork count and plan limits.

## Resource configuration

### Boat

Configurable items:

- `type` (`--type` on create): machine size. `small` = 2 vCPU / 4 GB / 51 GB; `default` = 4 / 8 / 51; `large` = 8 / 16 / 111 ($100 plan); `xlarge` = 16 / 32 / 251 ($250 plan). Default is `default`.
- No CPU-only or memory-only setting: the size picks CPU, memory and disk together.
- No GPU setting: all sizes are x86_64 and no size has a GPU.

Constraints:

- These four sizes are the only sizes; there is no custom size and nothing above `xlarge`. Below the plan, the create fails with `403 machine_class_plan_required`.
- Stop, resume and fork keep the size; a fork gets the source sandbox's size. Change it by stopping and resuming with `--type`.

### E2B

Configurable items:

- `cpuCount` / `cpu_count` on `Template.build`: the template's CPU cores; every sandbox from a fixed template uses it.
- `memoryMB` / `memory_mb` on `Template.build`: the template's memory.
- `maxCpuCount` / `max_cpu_count` and `maxMemoryMB` / `max_memory_mb` on `Template.build`: per-sandbox maximums, which turn the template into a resizable one.
- `cpuCount` / `memoryMB` on `Sandbox.create`: the size this sandbox chooses, on a resizable template only.
- `cpuCount` / `memoryMB` inside `onResume` on `Sandbox.connect`: the size a paused sandbox comes back with.
- `minFreeDiskMb` / `min_free_disk_mb` on `Template.build`: free disk target after the build (default 10 GiB Hobby, 20 GiB Pro/Enterprise; up to 25 GiB Hobby, 50 GiB Pro).
- No GPU option in the SDKs, CLI, API or a template definition.

Constraints:

- Resizable templates are private beta (SDK 2.64 for CPU, 2.66 for memory and resume sizing). CPU is any whole count from 1 to the maximum (an even maximum, or 1); memory is the template value up to the maximum in 128 MiB steps, capped by default at 3x the template value.
- On a fixed template only its own `cpuCount` and `memoryMB` are accepted. A running sandbox is never resized; sizes are chosen only when it starts.
- Disk is not configurable per sandbox: `diskSizeMB` is an API response field.
- Plan ceilings: 8 vCPU / 8 GiB on Hobby, up to 32 vCPU / 32 GiB on Pro and Enterprise.

### Daytona

Configurable items:

- `resources.cpu`: cores, default 0.5, minimum 0.125, maximum the CPU limit (limit default 16 cores).
- `resources.memory_mib`: MiB, default 1024, minimum 512, maximum the memory limit.
- `resources.disk_mib`: writable disk in MiB, default 512 (10240 when CPU or memory is set), minimum 10240, limit default 256 GiB.
- GPU: `daytona.v2.create_gpu(imageId, gpu_type=..., gpu_count=...)`. `gpu_count` 1–8 whole cards (max 1 with `gb10`); `gpu_type` is one type or a list in order of preference, from GB10 (DGX Spark), RTX 4090, RTX 5090, L40S, RTX PRO 6000, H100, H200, B200, B300, AMD MI355X. The GPU class also takes `resources` for CPU and memory.
- Snapshot records `cpu`, `mem` and `disk` (GiB), so sandboxes from one snapshot share that shape.

Constraints:

- A sandbox created from an image sets `resources` on the create parameters; a sandbox created from a snapshot inherits the resources defined on the snapshot.
- Resize: on a running sandbox CPU and memory can be increased without interruption; decreasing CPU or memory, or increasing disk, needs a stop first. Disk only grows and GPU allocation cannot be resized.
- Every allocation must stay within the organization's per-sandbox limits. GPU sandboxes are never persistent (no stop/start/pause).

### Modal

Configurable items:

- `cpu`: physical cores (1 core = 2 vCPUs), fractional, or (request, limit). Default request 0.125, range 0.125–64; the default limit is request + 16 cores.
- `memory`: MiB, or (request, limit). Default request 128, range 128–336 GiB for CPU-only sandboxes; GPU sandboxes allow at least 1 TiB depending on the model.
- `gpu`: a type or list of types, e.g. `"A100"`, `"T4:2"`, `"A100-80GB:4"` (`gpu?` / `gpuTypes` in the SDKs).
- No disk field.

Constraints:

- Sandboxes burst above their request and are billed `max(request, actual)`. Requests exceeding the maximum are rejected with `InvalidError`.
- Disk requests are billed by raising the memory request at 20:1 (500 GiB disk -> 25 GiB memory).
- Memory snapshots are not available for GPU sandboxes.

### Archil

Configurable items:

- `vcpu_count`: 1–32 vCPU per sandbox.
- `mem_size_mib`: 256–65536 (0.25–64 GiB) per sandbox.
- No disk size field: the root filesystem is an Archil disk, and `mounts` attaches additional existing disks at guest paths.
- No GPU: Firecracker microVMs only, and GPU support is not documented.

Constraints:

- That is the full supported range; no other size fields exist.
- Fork takes no CPU or memory fields; children inherit the source sandbox's CPU, memory and disk state.

### AgentENV

Configurable items:

- `--cpu` on `aenv pull` / `aenv build`: template vCPUs, default `[machine].vcpu_count` from the server config (2).
- `--memory` on `aenv pull` / `aenv build`: template memory in MiB, default `[machine].mem_size_mib` (1024).
- `--cpu`, `--memory` and `--disk-size-mb` on a cold start (`aenv start --cold <image>`): per-sandbox overrides; disk must be at least 1024 MiB and a multiple of 1024.
- No GPU option today: Firecracker boots Linux guests with no PCI bus or VFIO passthrough. A QEMU backend for GPU, Windows and macOS is an open proposal (issues #390, #520), not shipped.

Constraints:

- A warm start from a template or snapshot inherits CPU, memory and disk and cannot override them.
- A snapshot saves CPU / memory / disk settings; fork children inherit them together with filesystem, memory and network policy, and run on the same node.

## Network policy

### Boat

Configurable items:

- `network.mode`: `open` (default), `deny` (no outbound at all, including raw TCP over IPv4 and IPv6), `allow` (only the entries in `network.allow`). Set at create (`boat new --network ...`) or with `boat network set` / `PUT /sandboxes/{id}/network`.
- `network.allow`: up to 100 entries, each a domain, a wildcard (`*.github.com`) or a public IP / CIDR range. A domain entry allows TCP 443 and 80 to that name; a wildcard matches the domain and every subdomain; an IP or CIDR allows all protocols and ports except TCP 25. Domain entries do not allow SSH or a database port unless its IP or CIDR is added.
- `inbound`: `boat-only` (optionally with `inboundAllow` addresses) stops code inside from making a port public.
- `httpsAllow` / `httpsAllowAdd`: limits managed port URLs to your reverse proxy's addresses or CIDRs.
- No outbound proxy setting.

Constraints:

- Outbound TCP port 25 is refused in every mode. Snapshots, restores, the boat API, the AI credentials proxy, `boat exec`, file transfers and public URLs keep working in every mode.
- A change on a running sandbox also closes open connections the new mode does not allow. The policy stays across stop, resume, host move, fork (a fork copies its source's policy) and saved snapshots (a sandbox from one starts with the policy the saved sandbox had).
- Changing a policy needs network controls ($500/month plan or a grandfathered account, else `403 plan_required`) and an API key with the `network.write` action (only `admin` and `evals` presets). Widening, keeping or removing a limit works on any plan.
- Rules added inside the sandbox with `ufw` / `iptables` are not kept by snapshots and can be removed by root; the network policy is enforced outside the sandbox.

### E2B

Configurable items:

- `allowInternetAccess` / `allow_internet_access`: boolean, default true; false is equivalent to `network.denyOut: ['0.0.0.0/0']`.
- `network.allowOut`: IP addresses, CIDR blocks and domain names.
- `network.denyOut`: IP addresses, CIDR blocks and domain names; all traffic is expressed as `0.0.0.0/0` (the SDK selector callback `({ allTraffic }) => [allTraffic]` is the recommended form).
- `network.allowPublicTraffic`, `network.exposeLocalhostPorts`: inbound exposure of the sandbox.
- `network.dnsServers`, `network.httpsPorts`, `network.maskRequestHost`.
- `network.egressProxy`: bring-your-own SOCKS5 proxy (`address`, `username`, `password`, optional `tls` with `caCert`).
- `PUT /sandboxes/{sandboxID}/network` replaces the policy on a running sandbox.

Constraints:

- Outbound internet is on by default; the BYOP proxy tunnels TCP only, filtering runs before the proxy, and egress fails closed if the proxy is unreachable.

### Daytona

Configurable items:

- v2 `network_policy.block_all`: boolean, deny all egress not explicitly allowed.
- v2 `network_policy.allow_domains`: up to 10 domains, with `*.daytona.io` wildcard form.
- v2 `network_policy.allow_cidrs`: allowed CIDR ranges.
- v2 `network_policy.outbound_proxy`: `url` (http or https) plus optional credentials secret (project secret holding `username:password`, needs an https URL); create time only.
- v0 `networkAllowList` (IPv4 CIDRs), `domainAllowList` (domains and wildcards), `networkBlockAll` (boolean).
- Ports API for inbound exposure.

Constraints:

- The v0 fields are mutually exclusive: at most one non-empty value, empty-string lists count as unset, a conflicting combination returns `400`.
- A domain allow list implies blocking all other egress, and a non-null domain list cannot be combined with `block_all: false`.
- Network limits are enforced outside the sandbox, per sandbox.
- Organization tier applies first: Tier 1 and 2 restrict network at the organization level and sandbox settings cannot override them; Tier 3 and 4 give full internet by default and a sandbox-level allow list or block-all is strict (essential services such as GitHub, npm and PyPI no longer bypass it).
- Updates apply asynchronously; the API reports `desired` and `applied` revisions with an ETag for conditional updates or reset. A sandbox installs dependencies with open egress and switches to block-all before untrusted code runs, staying in place.

### Modal

Configurable items:

- `block_network`: boolean, default false; blocks all outbound traffic for the sandbox's lifetime and is irrevocable.
- `outbound_policy`: an ordered list of `OutboundPolicy` routes, the last of which must be `OutboundRoute.any()` (allow) or `OutboundRoute.any().block()` (deny everything not matched). Route kinds: `OutboundRoute.tls(domains=[...])` allows TLS by SNI, `OutboundRoute.https(domains=[...], header_replacements=[...])` also verifies the `Host` header and can inject secrets without exposing them, `OutboundRoute.ip(cidrs=[...])` allows by address.
- `allow_tls_decryption`: boolean on `OutboundPolicy`, creation time only; required for `https()` routes and secret injection.
- `inbound_cidr_allowlist` and exposed ports (`encrypted_ports`, `h2_ports`, `unencrypted_ports`).
- `set_outbound_policy()` changes a running sandbox's policy, including one created without a policy. `outbound_cidr_allowlist`, `outbound_domain_allowlist` and `_experimental_outbound_policy` are deprecated in favor of `outbound_policy`.

Constraints:

- Default: outbound connections to any public IP, while private, link-local and other reserved ranges are dropped; no incoming connections.
- The first matching route handles the traffic and no later route has any effect. A policy ending in `.block()` filters DNS: names get NXDOMAIN unless a `tls` or `https` route matches.
- `*.example.com` does not match `example.com`; list both.

### Archil

Configurable items:

- `network.egress.default`: `allow` or `deny`; `deny` blocks all egress not explicitly allowed.
- `network.egress.allow` and `network.egress.deny`: lists of CIDRs or domains.
- `network.egress.drain_on_pause`: hostname selectors (e.g. `bedrock-runtime.*.amazonaws.com`).
- Per-host request rules: a `transform` that adds headers (credential brokering) and a `forward_url` (egress forwarding).
- Port exposure for inbound; ports and services are private until exposed.
- `PUT /api/sandboxes/{sid}/network` replaces the policy on a running sandbox; `GET` reads the committed policy.
- No separate outbound proxy field.

Constraints:

- An update applies to new connections only, leaves the previous policy unchanged on rejection, is retained across later stops and resumes, and returns `409` on a stopped sandbox or a concurrent policy change. Existing network sessions are not terminated.
- Domain rules match hostnames read from HTTP and TLS traffic on any port: SNI for HTTPS (traffic stays encrypted), `Host` header and URI authority for plain HTTP. Once a policy has a domain rule, connections without a hostname (SSH, databases) are blocked unless their IP or CIDR is allowed, even with `default: "allow"`. HTTP/3 is blocked when domain filters or `drain_on_pause` selectors are present.
- TLS is decrypted only for hosts that need request-level work (`transform`, `forward_url`, `drain_on_pause`); Archil then installs an egress CA into the sandbox and sets `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE` and AWS bundle variables.
- Plans: Developer, Team and Enterprise can set policies; a sandbox without a policy on those plans has unrestricted egress. On Free every sandbox uses a managed allow list (package registries, Git hosts, container registries, OS mirrors, model APIs) and custom policies return `403 sandbox_network_plan_required`.

### AgentENV

Configurable items:

- Node level: `[network.egress].always_denied_cidrs` in the server config, applied before any sandbox policy and not overridable by `allowOut`.
- Sandbox `allow_internet_access` (`allowInternetAccess` on cold start): boolean, default true; false rejects destinations not explicitly allowed.
- Sandbox `network.allowOut`: IPv4 CIDRs, IPs and domain patterns (exact and `*.example.com`).
- Sandbox `network.denyOut`: IPv4 CIDRs and IPs only; domains are not supported.
- Sandbox `network.allowPublicTraffic`: boolean, default true; false requires the traffic access token (`e2b-traffic-access-token`).
- No outbound proxy setting.

Constraints:

- Evaluation order: node deny, then `allowOut`, then `denyOut`, then `allow_internet_access`. `allowOut` overrides an overlapping user `denyOut` but not node-level internal/reserved denies.
- Domain names work only in `allowOut` and only for HTTP/HTTPS, through a per-sandbox-namespace transparent egress proxy that redirects ports 80 and 443 and reads the Host header and SNI. When `allowOut` contains a domain, also set `denyOut: ["0.0.0.0/0"]` to block everything else.
- Both warm starts (template or snapshot) and cold starts (OCI image) accept the network policy; it can be replaced later with an update request.

## Remote-operation daemon

| Provider | In-sandbox daemon     | Covers filesystem | Covers processes | Reachable from outside           |
| -------- | --------------------- | ----------------- | ---------------- | -------------------------------- |
| Boat     | Yes ("boat agent")    | Yes               | Yes              | Not documented                   |
| E2B      | Yes (envd)            | Yes               | Yes              | Yes (port 49983)                 |
| Daytona  | Yes (Toolbox)         | Yes               | Yes              | Yes (toolbox proxy URL)          |
| Modal    | Not documented        | Yes (SDK / API)   | Yes (SDK / API)  | Yes (SDK / API)                  |
| Archil   | Yes (unnamed "agent") | Yes               | Yes              | Yes (process API over WebSocket) |
| AgentENV | Yes (envd)            | Yes               | Yes              | Yes (port 49983)                 |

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
