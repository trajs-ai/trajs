# Container composition

No provider except AgentENV exposes a Compose file as a first-class API. The others offer two ways to run multiple containers in one sandbox: Docker (Compose) inside the sandbox, and a native sidecar primitive (Modal only).

| Provider | Compose file as API | Native sidecars | How multiple containers run today |
| -------- | ------------------- | --------------- | --------------------------------- |
| Boat     | No | No | Docker and Compose preinstalled in the VM; run `docker compose` yourself |
| E2B      | No | No | Install Docker and Compose in a template, then run them inside the sandbox |
| Daytona  | No | No | Boot a Docker-in-Docker image (`docker:dind`), then run containers or Compose inside |
| Modal    | No | Yes (Sidecars, Beta) | Sidecars alongside the main container, or Docker inside a VM sandbox |
| Archil   | No | No | Docker and Compose supported inside the VM; start the daemon yourself |
| AgentENV | Yes (`aenv compose up`) | Yes, as Compose services | Compose file planned locally, one image drive per service inside one sandbox |

## Boat

- The base image ships Docker 29.7.0 with BuildKit and `docker compose` 5.3.1; `user` runs `docker` without `sudo`. There is no Compose API, so a project runs through `boat exec`.
- Snapshots keep Docker named volumes, every tagged image and container definitions; a Compose project is restored with `docker compose up` after a resume or fork. The Docker build cache and untagged `<none>` images are not kept.
- The network policy covers the Docker daemon and every container in the sandbox.
- Docker and Compose can start a few seconds after the sandbox is `ready`.
- The Harbor adapter (`harbor-boat`) runs Compose tasks this way: `main` built from the task Dockerfile or pulled from `docker_image`, sidecars from `docker-compose.yaml`, all in one sandbox.

## E2B

- No native Compose or multi-container API; the docs give an example template that installs `docker.io` plus a Compose plugin and runs a sample project inside the sandbox.
- The docs recommend at least 2 CPUs and 2 GB of memory for running Docker containers inside a sandbox.
- The Harbor E2B environment reaches multi-container tasks through Docker-in-Docker as well.

## Daytona

- No native Compose API. The Docker guide describes the supported pattern: pull the `docker:dind` image, create a sandbox from it, wait for the daemon with `sandbox.docker.wait_until_ready()`, then run `docker` or Compose through `sandbox.process.run`.
- Multi-container applications (app, database, cache in one sandbox) are a documented use case; the containers share the sandbox's CPU and memory.
- Images and containers pulled or built once are kept by an image capture or a snapshot, so the next sandbox does not pull them again.
- The Harbor Daytona environment uses the same DinD strategy for multi-container tasks.

## Modal

- Sandbox Sidecars (Beta) are isolated containers that run alongside the main Sandbox container on the same host. There is no Compose file support; the docs describe Sidecars as the alternative for splitting a multi-service app similar to Docker Compose.
- Sidecars are managed by the SDK (`_experimental_sidecars` in Python, `experimentalSidecars` in JS/Go), never from inside the sandbox, and can be created, terminated and replaced during the Sandbox's lifetime. Terminating the Sandbox stops all its Sidecars.
- Each Sidecar runs its own (pre-built) image, is isolated with the Sandbox's own boundary (gVisor or VM), shares the Sandbox's CPU and memory, and has its own outbound network policy fixed at creation (per-sidecar CIDR/domain allowlists and Proxies; `block_network` and `outbound_policy` are not supported).
- Communication: the main container is `main`, each Sidecar is its own `name` in `/etc/hosts`; they share an internal bridge network; traffic between them is not subject to the Sandbox Outbound Policy.
- Sidecars support `exec`, filesystem and directory snapshots into Images, Volumes, Cloud Bucket Mounts, OIDC identity tokens, and a `proxy_traffic_via_sidecar` relay for main-container HTTPS.
- Limits: 250 concurrent Sidecars per Sandbox; pre-built images only; no stdin/stdout/stderr streams; no memory snapshots; on GPU Sandboxes Sidecars are CPU-only and cannot mount Cloud Bucket Mounts; on the VM runtime memory must be reserved for Sidecars at Sandbox launch, and Windows Sidecars need at least 2048 MiB reserved.
- Docker inside a VM Sandbox is the other path: start `dockerd` as the entrypoint, containers on the Docker bridge reach each other, and `/var/lib/docker` is included in filesystem snapshots. The Harbor Modal environment runs multi-container tasks this way.

## Archil

- No native Compose API; the compatibility table says Docker and Docker Compose are supported inside the sandbox, with the daemon started by the user. OverlayFS and Docker's `overlay2` work on the sandbox's ext4 root filesystem, and `/dev/kvm` is not available inside the sandbox (Docker does not need it).
- Guest `iptables` / `nftables` work for container networks but cannot override the sandbox's egress policy.
- Archil services (`archil services create`) are supervised processes inside the sandbox, not containers; they can publish their own hostnames when the sandbox has `enable_service_ingress: true`. No sidecar primitive.

## AgentENV

- `aenv compose up` runs a Compose project inside one sandbox. It uses only the existing sandbox API: a bundled planner (`aenv-compose-plan`, using compose-go) loads the project locally as `docker compose config` does, checks that the sandbox can run it, builds services that declare `build`, cold starts a Compose guest image with one writable image drive per service, and starts the services through `envd` with `docker compose up --wait --pull never --no-build`.
- Project options behave as in Docker Compose: `-f` (repeatable, `-` reads stdin), `--project-directory`, `--env-file`, `-p` / `--project-name`, `--profile`, `--env`. Sandbox options: `--base-image`, `--no-build`, `--timeout`, `--startup-timeout`, `--cpu`, `--memory`, `--disk-size-mb`, `--planner`.
- `aenv compose build` builds each service that declares `build` without starting a sandbox and writes `compose.aenv.yaml` with image digests; `--image-repository` also pushes each image to a registry and references those tags.
- Services reach each other by service name; published TCP ports are reachable through the sandbox proxy; containers are named `PROJECT-SERVICE-1`; each invocation creates a new sandbox.
- Compose sandboxes support pause, resume, snapshots and forks. VM snapshots keep the running Docker, containerd and snapshotter processes, so restoring one does not register images or start Compose again; a fork gives each child its own copy of the service drives.
- Supported scope:
  - 1–24 selected services with one container each (rendered project up to 4 MiB); `jobs`, `models` and `provider` services are rejected; `scale` and `deploy.replicas` above 1 are rejected; `linux/amd64` only.
  - Named volumes with the local driver, `tmpfs`, and bind mounts from guest paths only; relative bind sources and external volumes, networks, configs and secrets are rejected; inline config `content` works.
  - Bridge networks and `network_mode` of `none`, `host`, `bridge` or `service:<name>`; published TCP ports bind to all guest addresses; port 49983 is reserved for `envd`.
  - Build fields accepted: `context` (local directories only), `dockerfile`, `dockerfile_inline`, `args`, `target`, `no_cache`; `secrets`, `ssh`, `additional_contexts`, `entitlements` and `privileged` are rejected.
  - Guest-only service options such as `privileged`, `cap_add`, `devices` and `sysctls` pass through, because the VM is the isolation boundary.

## Abstraction implications

- Only AgentENV accepts a Compose file; for every other provider a multi-container environment is a script that installs or boots Docker and runs Compose inside the sandbox.
- Modal's Sidecars are the only native sidecar primitive: separate images, own network policy, SDK-managed lifecycle, shared CPU and memory, and no memory snapshot.
- AgentENV's Compose path is the only one that couples composition to snapshot, fork and pause semantics (running Docker and services are restored from a VM snapshot, fork copies each service drive).
