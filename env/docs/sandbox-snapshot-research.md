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
