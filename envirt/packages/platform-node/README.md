# @trajs/envirt-platform-node

`NodeBash.layer` runs the virtual Bash interpreter from `@trajs/envirt` with
a temporary filesystem and registered WASI Preview 1 commands. It provides
`CommandEnv`, `ProcessEnv`, `Bash.Sessions`, `FileSystemEnv` and `FileHandleEnv` together.
Use `Bash.openSession()` inside an Effect scope to preserve shell state across scripts.

## Run a script

`NodeBash.layer()` already provides the core commands `ls`, `cat`, `mkdir`, `mktemp`,
`rm`, `mv` and `cp`. They run in the interpreter process. This example adds
`Command.coreutils`, which includes the packaged uutils `sed` command.
The layer has no host PATH lookup.

```ts
import { Bash, Command } from "@trajs/envirt";
import { NodeBash } from "@trajs/envirt-platform-node";
import { Effect } from "effect";

const shell = NodeBash.layer({ commands: Command.coreutils });

const result = await Bash.runShell(`
  echo before > source
  cp source copy
  sed -i 's/before/after/' copy
  cat source copy
`).pipe(Effect.provide(shell), Effect.runPromise);

console.log(new TextDecoder().decode(result.stdout)); // "before\nafter\n"
```

Use the same `commands` array for `Command.make` and `Command.wasm`. Both
follow the same name checks. The name becomes the guest's `argv[0]`, so
several commands can share a multicall binary. Relative module paths use
the host working directory at layer build time.

## TypeScript and QuickJS

Use `ts` from `Command.coreutils` to run a TypeScript file after it passes
strict type checking.

```ts
import { Bash, Command } from "@trajs/envirt";
import { NodeBash } from "@trajs/envirt-platform-node";
import { Effect } from "effect";

const shell = NodeBash.layer({ commands: Command.coreutils });
const result = await Bash.runShell(`
  mkdir work && cd work
  echo 'export const n: number = 41' > value.ts
  echo 'import { n } from "./value.ts"; console.log(n + 1)' > main.ts
  ts main.ts
`).pipe(Effect.provide(shell), Effect.runPromise);

console.log(new TextDecoder().decode(result.stdout)); // "42\n"
```

To use a project's `tsconfig.json`, run `tsc && js dist/main.js` with the
appropriate output path. `tsc` runs in a WASI child process. `js` runs QuickJS
in the interpreter process with [limited guest capabilities](../core/README.md#typescript-and-quickjs).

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
- `tests/typescript.test.ts` exercises `tsc && js` and `ts` through the shell.
  It checks project builds, relative imports, file paths and whether a type
  error in an imported module prevents writes.
- `tests/javascript.test.ts` checks binary file slices, recovery from a cache
  miss and preservation of a non-empty directory after a failed removal.
