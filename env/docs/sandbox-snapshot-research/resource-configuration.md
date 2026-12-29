# Resource configuration

## Boat

Configurable items:

- `type` (`--type` on create): machine size. `small` = 2 vCPU / 4 GB / 51 GB; `default` = 4 / 8 / 51; `large` = 8 / 16 / 111 ($100 plan); `xlarge` = 16 / 32 / 251 ($250 plan). Default is `default`.
- No CPU-only or memory-only setting: the size picks CPU, memory and disk together.
- No GPU setting: all sizes are x86_64 and no size has a GPU.

Constraints:

- These four sizes are the only sizes; there is no custom size and nothing above `xlarge`. Below the plan, the create fails with `403 machine_class_plan_required`.
- Stop, resume and fork keep the size; a fork gets the source sandbox's size. Change it by stopping and resuming with `--type`.

## E2B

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

## Daytona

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

## Modal

Configurable items:

- `cpu`: physical cores (1 core = 2 vCPUs), fractional, or (request, limit). Default request 0.125, range 0.125–64; the default limit is request + 16 cores.
- `memory`: MiB, or (request, limit). Default request 128, range 128–336 GiB for CPU-only sandboxes; GPU sandboxes allow at least 1 TiB depending on the model.
- `gpu`: a type or list of types, e.g. `"A100"`, `"T4:2"`, `"A100-80GB:4"` (`gpu?` / `gpuTypes` in the SDKs).
- No disk field.

Constraints:

- Sandboxes burst above their request and are billed `max(request, actual)`. Requests exceeding the maximum are rejected with `InvalidError`.
- Disk requests are billed by raising the memory request at 20:1 (500 GiB disk -> 25 GiB memory).
- Memory snapshots are not available for GPU sandboxes.

## Archil

Configurable items:

- `vcpu_count`: 1–32 vCPU per sandbox.
- `mem_size_mib`: 256–65536 (0.25–64 GiB) per sandbox.
- No disk size field: the root filesystem is an Archil disk, and `mounts` attaches additional existing disks at guest paths.
- No GPU: Firecracker microVMs only, and GPU support is not documented.

Constraints:

- That is the full supported range; no other size fields exist.
- Fork takes no CPU or memory fields; children inherit the source sandbox's CPU, memory and disk state.

## AgentENV

Configurable items:

- `--cpu` on `aenv pull` / `aenv build`: template vCPUs, default `[machine].vcpu_count` from the server config (2).
- `--memory` on `aenv pull` / `aenv build`: template memory in MiB, default `[machine].mem_size_mib` (1024).
- `--cpu`, `--memory` and `--disk-size-mb` on a cold start (`aenv start --cold <image>`): per-sandbox overrides; disk must be at least 1024 MiB and a multiple of 1024.
- No GPU option today: Firecracker boots Linux guests with no PCI bus or VFIO passthrough. A QEMU backend for GPU, Windows and macOS is an open proposal (issues #390, #520), not shipped.

Constraints:

- A warm start from a template or snapshot inherits CPU, memory and disk and cannot override them.
- A snapshot saves CPU / memory / disk settings; fork children inherit them together with filesystem, memory and network policy, and run on the same node.
