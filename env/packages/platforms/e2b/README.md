# @trajs/env-platform-e2b

## Port URLs

Provide the same Distilled connection you use for sandbox operations. The
service uses the sandbox domain, which defaults to `e2b.app`.

```ts
import { sandboxConnection } from "@distilled.cloud/e2b";
import { PortEnv } from "@trajs/env";
import { E2BPortEnv } from "@trajs/env-platform-e2b";
import { Effect, Layer } from "effect";

const native = E2BPortEnv.layer.pipe(Layer.provide(sandboxConnection({ sandboxId: "demo" })));
const preview = PortEnv.getUrl(3000).pipe(Effect.provide(native));
// https://3000-demo.e2b.app/
```

With Alchemy, pass a handle from `CreateSandbox` or `ConnectSandbox`. The layer
uses the host's `RuntimeContext` to read the URL from `sandbox.getTcpPort(port)`.

```ts
import type { SandboxOperations } from "@alchemy.run/e2b/SandboxClient";
import { PortEnv } from "@trajs/env";
import { E2BAlchemyPortEnv } from "@trajs/env-platform-e2b";
import { Effect } from "effect";

const preview = (sandbox: SandboxOperations) =>
  PortEnv.getUrl(3000).pipe(Effect.provide(E2BAlchemyPortEnv.layer(sandbox)));
```

Both layers leave the sandbox's traffic policy unchanged. Requests to private
services still need the `e2b-traffic-access-token` header.
