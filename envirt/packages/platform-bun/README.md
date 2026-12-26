# @trajs/envirt-platform-bun

`BunBash.layer()` provides `ProcessEnv`, `FileSystemEnv` and `FileHandleEnv` for
the virtual Bash interpreter in `@trajs/envirt`. It includes `ls`, `cat`, `mkdir`,
`rm`, `mv` and `cp`. Commands are resolved from the interpreter's registry,
without searching the host PATH.

## Run a script

This example uses the WASI binary from `@webpodjs/tool-busybox` for `sed`.

```ts
import { Bash } from "@trajs/envirt";
import { BunBash } from "@trajs/envirt-platform-bun";
import { Effect } from "effect";

const sed = Bun.resolveSync("@webpodjs/tool-busybox/bin/busybox.wasm", import.meta.dir);

const result = await Bash.runShell("echo before | sed 's/before/after/' > note && cat note").pipe(
  Effect.provide(BunBash.layer({ wasm: { sed } })),
  Effect.runPromise,
);

console.log(new TextDecoder().decode(result.stdout)); // "after\n"
```

Each key in `wasm` becomes the command name and `argv[0]`. Module paths resolve
on the host when the layer is built. Register Effect commands with `commands`.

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
