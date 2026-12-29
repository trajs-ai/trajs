# @trajs/envirt-platform-bun

`BunBash.layer()` provides `CommandEnv`, `ProcessEnv`, `Bash.Sessions`, `FileSystemEnv` and
`FileHandleEnv` for the virtual Bash interpreter in `@trajs/envirt`. Use
`Bash.openSession()` inside an Effect scope to preserve shell state across scripts.
The interpreter includes `ls`, `cat`, `mkdir`, `mktemp`, `rm`, `mv` and `cp`. It resolves
commands from its registry without searching the host PATH.

## Run a script

This example registers `Command.coreutils` and uses its packaged uutils `sed`.

```ts
import { Bash, Command } from "@trajs/envirt";
import { BunBash } from "@trajs/envirt-platform-bun";
import { Effect } from "effect";

const result = await Bash.runShell("echo before | sed 's/before/after/' > note && cat note").pipe(
  Effect.provide(BunBash.layer({ commands: Command.coreutils })),
  Effect.runPromise,
);

console.log(new TextDecoder().decode(result.stdout)); // "after\n"
```

Use the same `commands` array for `Command.make` and `Command.wasm`. Both
follow the same name checks. The name becomes the guest's `argv[0]`, so
several commands can share a multicall binary. Relative module paths use
the host working directory at layer build time.

Each layer build creates a private directory under `tempDirectory` or the OS
temporary directory. Provide the layer once around several calls to share files.
Closing the scope stops active commands and removes the directory.

## WASI commands

Each invocation uses `Bun.spawn` to run a separate Bun process. Standard input,
output and error stream through pipes. Bun IPC carries arguments, exported
variables and the result so Bash can distinguish a nonzero exit from a trap.

Use trusted WASI Preview 1 modules that export `memory` and `_start`. The runner
uses Bun's `node:wasi` implementation with the private directory preopened as
`/`. This provides no security guarantee for untrusted code. Modules must honor
`PWD` for relative paths to follow the virtual working directory.
