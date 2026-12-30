# @trajs/env-platform-node

## Local service URLs

```ts
import { PublicServiceEnv } from "@trajs/env";
import { NodePublicServiceEnv } from "@trajs/env-platform-node";
import { Effect } from "effect";

const preview = PublicServiceEnv.getHostUrl(3000).pipe(Effect.provide(NodePublicServiceEnv.layer));
// http://127.0.0.1:3000/
```

The URL points to the IPv4 loopback interface of the machine running Node.js.
Looking it up opens no listener or tunnel.
