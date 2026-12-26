# @trajs/envirt-platform-node

`NodeBash.layer` runs the virtual Bash interpreter from `@trajs/envirt` with
a temporary filesystem and registered WASI Preview 1 commands. It provides
`ProcessEnv`, `FileSystemEnv` and `FileHandleEnv` together.

## Run a script

`NodeBash.layer()` already provides the core commands `ls`, `cat`, `mkdir`,
`rm`, `mv` and `cp`. They run in the interpreter process. This example adds
only BusyBox `sed` via WASI. The layer has no host PATH lookup.

```ts
import { createRequire } from "node:module";

import { Bash } from "@trajs/envirt";
import { NodeBash } from "@trajs/envirt-platform-node";
import { Effect } from "effect";

const { resolve } = createRequire(import.meta.url);
const sed = resolve("@webpodjs/tool-busybox/bin/busybox.wasm");

const shell = NodeBash.layer({ wasm: { sed } });

const result = await Bash.runShell(`
  echo before > source
  cp source copy
  sed -i 's/before/after/' copy
  cat source copy
`).pipe(Effect.provide(shell), Effect.runPromise);

console.log(new TextDecoder().decode(result.stdout)); // "before\nafter\n"
```

Each key in `wasm` becomes a command name and its `argv[0]`. This lets one
multicall module supply several utilities. Paths refer to host files and
resolve when the layer is built. Use `commands` to register Effect commands
alongside WASM commands. Both go through `Bash.layer`'s name checks.

## TypeScript and QuickJS

`@typescript/typescript-wasip1-wasm` runs `tsc` as a WASI command with the same
`wasm` option. Its library files come from the module itself, so the layer only
needs the binary path. The virtual directory becomes `PWD`, which `tsc` uses to
find `tsconfig.json` and resolve relative paths.

```ts
const tsc = resolve("@typescript/typescript-wasip1-wasm/lib/tsc.wasm");
const layer = NodeBash.layer({ wasm: { tsc } });

await Bash.runShell("cd /work && tsc").pipe(Effect.provide(layer), Effect.runPromise);
```

`quickjs-wasi` runs the emitted JavaScript on the host. `QuickJS.create` is
host-side, so it reads the module from disk and evaluates the source `tsc`
wrote into the layer's directory.

```ts
const vm = await QuickJS.create({
  wasm: readFileSync(resolve("quickjs-wasi/quickjs.wasm")),
  moduleLoader: { load: (name) => sources.get(name) ?? "" },
});
const promise = vm.evalCode(source, "main.js", EvalFlags.TYPE_MODULE);
vm.executePendingJobs();
const result = await vm.resolvePromise(promise);
```

## One directory per layer build

The layer creates a private child of `tempDirectory` (the OS temporary
directory by default) before constructing Bash. All three views refer to the
same files.

| Consumer                                         | How it accesses the root           |
| ------------------------------------------------ | ---------------------------------- |
| Bash input, globbing, `cd` and application reads | `FileSystemEnv.layerHostDir(root)` |
| Bash output redirection and open handles         | `FileHandleEnv.layerHostDir(root)` |
| Each WASI instance                               | `preopens: { "/": root }`          |

Provide the layer once around a sequence of calls to share files. Closing
the scope stops active commands and removes its directory. Separate builds
can use the same filenames independently.

## Command execution

`wasi.start()` runs synchronously. Each invocation gets a Node child running
the packaged WASI entry point, so a blocked read leaves the interpreter free
to run the other pipeline stages. Each child loads and compiles its module.
This trades startup time for independent state and interruptible execution.

The runner reads arguments and exported variables from descriptor 3. The
guest uses the standard input and output pipes, with descriptor 4 for its
stderr. Effect forwards these streams concurrently with backpressure.

On completion the runner writes the guest's shell exit status to descriptor 5. The Node process keeps its own exit code and stderr for diagnostics.
A guest can exit unsuccessfully and still participate in `cmd || recover`.
A load error or trap fails the process through `ProcessEnv`.

## Compatibility

- Use trusted modules that export `memory` and `_start` and import only
  WASI Preview 1. [Node's experimental WASI implementation](https://nodejs.org/api/wasi.html)
  provides no security guarantee for untrusted code.
- Preview 1 has no standard working-directory parameter. The layer checks
  the virtual directory and supplies it as `PWD`. The tested uutils and
  BusyBox builds honor it. Use absolute guest paths for modules that ignore it.
- A child pipe can read ahead. When several commands share stdin in sequence,
  give a file-only command explicit input, as in `{ sed -n 1p file </dev/null; read line; }`,
  to preserve the stream for the next command.

## Verification

From the repository root run `vp test envirt/packages/platform-node/tests`.
The Node project resolves pinned WASM binaries from development dependencies.
It needs no host utilities or network access during the tests.

- `tests/wasi.test.ts` exercises direct process calls, paths, binary streams,
  output before EOF, interruption and module failures.
- `tests/node-bash.test.ts` runs scripts across builtins, Effect commands,
  uutils and BusyBox sed. It checks file contents, pipelines, diagnostics,
  independent layer builds and cleanup after failed registration.
- `tests/typescript.test.ts` compiles TypeScript with WASI `tsc` inside the
  layer and runs the emitted modules in QuickJS. It checks the type error
  diagnostic, the empty output on failure and the program's printed result.
