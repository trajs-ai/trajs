# @trajs/env-platform-node

## Local port URLs

```ts
import { PortEnv } from "@trajs/env";
import { NodePortEnv } from "@trajs/env-platform-node";
import { Effect } from "effect";

const preview = PortEnv.getUrl(3000).pipe(Effect.provide(NodePortEnv.layer));
// http://127.0.0.1:3000/
```

The URL points to the IPv4 loopback interface of the machine running Node.js.
Looking it up opens no listener or tunnel.
