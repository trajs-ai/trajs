# @trajs/env-build

`Builder.make` checks the build instructions against the provider's capabilities. Its callback returns `{ reference, digest }` for the built artifact. The builder combines that identity with `template.start` in a serializable `Snapshot`.

```ts
import { Template } from "@trajs/env-build";

const template = Template.fromImage("node:22").pipe(
  Template.copy(["./app"], "/app"),
  Template.workdir("/app"),
  Template.start(["node", "server.js"], { ready: { cmd: ["node", "check.js"] } }),
);
```

`Template.toContainerfile` renders the main command as `CMD`. The runtime reads the readiness command from the snapshot. Build credentials and per-instance options stay outside the snapshot.
