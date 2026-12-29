# @trajs/env-platform-bun

Use `BunServices.BunProcessLayers` for all four process services, or
provide each layer independently.

```ts
import { CommandEnv } from "@trajs/env";
import { BunServices } from "@trajs/env-platform-bun";
import { Effect } from "effect";

const check = CommandEnv.run({ program: "git", args: ["status", "--short"] }).pipe(
  Effect.provide(BunServices.BunProcessLayers),
);
```

| Layer                 | Service      | Implementation                                  |
| --------------------- | ------------ | ----------------------------------------------- |
| `BunProcessEnv.layer` | `ProcessEnv` | `Bun.spawn` with piped stdin, stdout and stderr |
| `BunCommandEnv.layer` | `CommandEnv` | `CommandEnv.layer` over the Bun process service |
| `BunShellEnv.layer`   | `ShellEnv`   | Bun Shell (`Bun.$`)                             |
| `BunPtyEnv.layer`     | `PtyEnv`     | `Bun.spawn` with a native terminal on POSIX     |

```ts
import { CommandEnv, ShellEnv } from "@trajs/env";
import { BunCommandEnv, BunShellEnv } from "@trajs/env-platform-bun";
import { Effect } from "effect";

const command = CommandEnv.run({ program: "echo", args: ["$HOME"] }).pipe(
  Effect.provide(BunCommandEnv.layer),
);

const shell = ShellEnv.run({ script: 'echo "$HOME"' }).pipe(Effect.provide(BunShellEnv.layer));
```

Use argument arrays for literal input. Bun Shell interprets the entire script
as trusted shell syntax and returns a numeric `ReportedCode`. Native process
and terminal handles distinguish `Exited` from `Signaled`.

Read terminal output while the process runs. Bun's terminal callbacks cannot
pause reads. If 256 chunks are waiting and another arrives, the output stream
fails with `PtyError` and the terminal closes.
