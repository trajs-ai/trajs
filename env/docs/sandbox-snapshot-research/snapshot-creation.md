# Snapshot creation

Snapshot creation from a sandbox is not a uniform action across providers.

| Provider | Snapshot content                                                                                             | Kinds / creation                                                                                                           | Source sandbox impact                                                                            | Config kept                                                                          | Limits                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Boat     | Disk only, no memory or processes                                                                            | Automatic snapshots every minute while running and once at stop, newest only; named `boat snapshot <id> <name>`, no expiry | Not documented                                                                                   | Saved snapshot keeps network policy; `ufw` / `iptables` rules are not kept           | No warm snapshot                                                                                                   |
| E2B      | Filesystem + memory by default; `mode: 'filesystem'` disk only                                               | Snapshot; `fork` snapshots the source in place                                                                             | Briefly pauses and resumes automatically, dropping active connections                            | Not documented                                                                       | No GPU; fork `count` up to 20                                                                                      |
| Daytona  | image capture (filesystem only); full snapshot (memory + disk); checkpoint (GPU)                             | Three kinds; container cold snapshot / VM hot snapshot                                                                     | Not documented                                                                                   | `cpu`, `mem` and `disk` recorded and inherited                                       | Full snapshot Linux only; Windows / macOS image capture only; GPU sandboxes not persistent                         |
| Modal    | filesystem, directory, memory (memory + filesystem)                                                          | Three kinds; no separate fork API, multiple sandboxes can be created from one snapshot                                     | Memory snapshot terminates the source; cannot run while an exec is in progress                   | Not documented                                                                       | Memory snapshot Alpha and expires after 7 days; no GPU                                                             |
| Archil   | Checkpoint: disk only, named, immutable; pause records CPU + memory but is one-to-one                        | checkpoint (~13 ms), branch (~33 ms), pause, fork                                                                          | Checkpoint not documented; fork from running / paused source inherits CPU, memory and disk state | Checkpoint is disk only; fork inherits the source's shape                            | No reusable memory snapshot; additional disk mounts must be stopped before forking; only the root disk is branched |
| AgentENV | VM state + memory, rootfs, attached drives / volumes, CPU / memory / disk settings and environment variables | `aenv snapshot create <sandbox-id>` from a running sandbox; local or distributed, local can be promoted                    | Incremental, documented within 100 ms; source impact not documented                              | CPU, memory, disk and environment variables; warm start inherits and cannot override | Pause is single-use and node-bound; fork `count` 1–100 and children run on the same node                           |

## Key differences

- **Content depth**: disk-only (Boat; E2B `filesystem`; Daytona image capture; Modal filesystem / directory; Archil checkpoint), disk + memory reusable warm snapshot (E2B default; Daytona full snapshot; Modal memory snapshot; AgentENV), and no reusable memory snapshot (Boat; Archil, whose pause is a one-to-one continuation).
- **Kinds and entry points**: Daytona separates image capture, full snapshot and GPU checkpoint; Modal separates filesystem, directory and memory snapshots; E2B uses `mode`; Boat separates automatic and named snapshots; Archil separates checkpoint, branch, pause and fork; AgentENV separates local and distributed snapshots.
- **Source impact**: E2B pauses the source during snapshot and fork and drops active connections; Modal memory snapshots terminate the source and cannot run during an exec; AgentENV documents incremental snapshots within 100 ms; Boat, Daytona and Archil checkpoint do not document source impact.
- **Config kept**: Daytona records CPU / memory / disk; AgentENV also saves environment variables; Boat saved snapshots keep network policy but not in-sandbox `ufw` / `iptables` rules; E2B derives resources from templates; Modal and Archil do not document resource capture.
- **Lifecycle and reuse**: Modal memory snapshots expire after 7 days; Boat auto snapshots keep only the newest and named snapshots have no expiry; Archil checkpoints are named and immutable with CoW branches; AgentENV has local snapshots that can be promoted to distributed; Daytona can keep a warm pool built from a snapshot; Modal creates multiple sandboxes from one snapshot.
- **Hard constraints**: Daytona full snapshots are Linux only, Windows / macOS support image capture only, container sandboxes only save the filesystem (cold snapshot) and VM sandboxes save files and memory (hot snapshot); Daytona GPU only uses checkpoint and GPU sandboxes are not persistent; Modal memory snapshots are Alpha and unavailable for GPUs; E2B has no GPU; Archil requires additional mounts to be stopped before forking and branches only the root disk.

## Related actions that are not snapshots

- **Pause**: Archil pauses CPU and memory for a one-to-one `/resume`, not a reusable snapshot; AgentENV pause stores a single-use continuation on its node, not guaranteed to survive host power loss or a kernel crash.
- **Fork**: E2B `fork` snapshots the source in place and creates new sandboxes with files, processes and memory (`count` up to 20); AgentENV `fork` briefly pauses the source and creates children with filesystem, memory, network policy, security mode and CPU / memory / disk configuration on the same node (`count` 1–100); Archil forks from running or paused sources inherit CPU, memory and disk state while forks from stopped sources cold-boot from disk; Daytona fork copies disk and memory with OS-dependent memory behavior and requires a persistent sandbox; Boat forks from the newest disk snapshot.
- **Branch**: Archil `branch` is a writable CoW disk copy from a checkpoint, not a snapshot.

## Abstraction implications

Cross-provider snapshot APIs need capability flags for:

- `preserves_memory`: whether memory and running processes are included.
- `snapshot_kind`: disk, memory, directory, GPU checkpoint and provider-specific distinctions.
- `source_impact`: pause, termination, or exclusion of concurrent exec.
- `captured_resources`: whether CPU, memory, disk, environment variables and network policy are captured.
- `expiry` / `reusability`: whether a snapshot expires, is immutable, or can restore multiple sandboxes.
- `sharing_scope`: local vs distributed, same-node requirement and promotion.
- `constraints`: OS, GPU, container vs VM, additional mounts, fork count and plan limits.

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
