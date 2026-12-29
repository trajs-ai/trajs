# @trajs/env-platform-node

Use `NodeServices.NodeProcessLayers` for all four process services, or
provide each layer independently.

```ts
import { CommandEnv } from "@trajs/env";
import { NodeServices } from "@trajs/env-platform-node";
import { Effect } from "effect";

const check = CommandEnv.run({ program: "git", args: ["status", "--short"] }).pipe(
  Effect.provide(NodeServices.NodeProcessLayers),
);
```

| Layer                  | Services                            | Use                                                                         |
| ---------------------- | ----------------------------------- | --------------------------------------------------------------------------- |
| `NodeProcessEnv.layer` | `ProcessEnv`, `ChildProcessSpawner` | Stream bytes or run Effect child processes directly.                        |
| `NodeCommandEnv.layer` | `CommandEnv`                        | Run a program with literal arguments and return stdout and stderr as bytes. |
| `NodeShellEnv.layer`   | `ShellEnv`                          | Run a trusted script in the system shell and return text.                   |
| `NodePtyEnv.layer`     | `PtyEnv`                            | Open an interactive terminal with `node-pty`.                               |

For code that previously used `NodeProcessEnv.layer` to run one-shot commands,
provide `NodeCommandEnv.layer`. If the program also spawns processes, combine
the two layers.

```ts
import { NodeCommandEnv, NodeProcessEnv } from "@trajs/env-platform-node";
import { Layer } from "effect";

const host = Layer.merge(NodeProcessEnv.layer, NodeCommandEnv.layer);
```

Each module also has a direct import path, such as
`@trajs/env-platform-node/NodeShellEnv`.
