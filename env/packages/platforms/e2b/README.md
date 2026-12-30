# @trajs/env-platform-e2b

## Public service URLs

Provide the same Distilled connection you use for sandbox operations. The
service uses the sandbox domain, which defaults to `e2b.app`.

```ts
import { sandboxConnection } from "@distilled.cloud/e2b";
import { PublicServiceEnv } from "@trajs/env";
import { E2BPublicServiceEnv } from "@trajs/env-platform-e2b";
import { Effect, Layer } from "effect";

const native = E2BPublicServiceEnv.layer.pipe(
  Layer.provide(sandboxConnection({ sandboxId: "demo" })),
);
const preview = PublicServiceEnv.getHostUrl(3000).pipe(Effect.provide(native));
// https://3000-demo.e2b.app/
```

With Alchemy, pass a handle from `CreateSandbox` or `ConnectSandbox`. The layer
uses the host's `RuntimeContext` to read the URL from `sandbox.getTcpPort(port)`.

```ts
import type { SandboxOperations } from "@alchemy.run/e2b/SandboxClient";
import { PublicServiceEnv } from "@trajs/env";
import { E2BAlchemyPublicServiceEnv } from "@trajs/env-platform-e2b";
import { Effect } from "effect";

const preview = (sandbox: SandboxOperations) =>
  PublicServiceEnv.getHostUrl(3000).pipe(Effect.provide(E2BAlchemyPublicServiceEnv.layer(sandbox)));
```

Both layers leave the sandbox's traffic policy unchanged. Requests to private
services still need the `e2b-traffic-access-token` header.
