# Sandbox snapshot research

| Provider | Has snapshot | Can create warm snapshot (includes memory) | Can fork |
| -------- | ------------ | ------------------------------------------ | -------- |
| Boat     | Yes          | No                                         | Yes      |
| E2B      | Yes          | Yes                                        | Yes      |
| Daytona  | Yes          | Yes (full snapshot / hot snapshot)         | Yes      |
| Modal    | Yes          | Yes (Alpha)                                | Yes      |
| Archil   | Yes          | Yes (pause)                                | Yes      |
| AgentENV | Yes          | Yes                                        | Yes      |

Archil's pause captures memory but is a one-to-one resume, not a reusable snapshot.

## Documents

- [Snapshot creation](./snapshot-creation.md): snapshot content, kinds and entry points, source sandbox impact, config kept, limits, per-provider facts, related actions that are not snapshots, and the capability flags an abstraction needs.
- [Resource configuration](./resource-configuration.md): configurable CPU, memory, disk and GPU per provider and their constraints.
- [Network policy](./network-policy.md): configurable egress and inbound settings per provider and their constraints.
- [Remote-operation daemon](./remote-operation-daemon.md): the in-sandbox daemon or API serving filesystem and process operations, and how it is reached.
- [Container composition](./container-composition.md): docker compose / Compose spec support and native sidecar containers per provider.
