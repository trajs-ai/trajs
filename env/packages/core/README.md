# @trajs/env

## Environment templates

A template describes how to build an image and how to start a sandbox from its
snapshot. Use `buildResources` for the image build and `resources` for the
sandbox. A network policy applies to the sandbox. The network mode of a
`RUN` instruction applies during the build.

```ts
import { Containerfile, Instruction, Network, Resources, Template } from "@trajs/env/build";
import { BuildImage, RunSandbox } from "@trajs/env/platform";
import { Effect } from "effect";

const app = Template.make({
  containerfile: Containerfile.make("node:22", Instruction.run("node -v", { network: "none" })),
  buildResources: Resources.make(Resources.cpuCount(2)),
  resources: Resources.make(Resources.memory("2 GiB")),
  network: Network.make(Network.blockEgress()),
});

type Needs = Template.Requirements<typeof app>;
const required = Template.requirements(app);
// required.build = ["resources.cpuCount", "run.network.none"]
// required.run = ["network.egress.block", "resources.memory"]

const launch = Effect.gen(function* () {
  const image = yield* BuildImage.BuildImage<"Default", ReadonlyArray<Needs["build"]>>();
  const sandbox = yield* RunSandbox.RunSandbox<"Default", ReadonlyArray<Needs["run"]>>();
  const snapshot = yield* image.buildFromTemplate(app);
  return yield* sandbox.createFromTemplate(snapshot)(app);
});
```

`image.buildFromTemplate(app)` calls `image.build(app.containerfile, ...)` with
the template's context and build resources. Pass registry credentials and an
image tag at build time with `image.buildFromTemplate(app, { registry, tag })`.
`sandbox.createFromTemplate(snapshot)(app)` passes only `resources` and
`network` to the sandbox platform.

Only `containerfile` is required. Set `context` to supply local files.
The helpers `buildImage(app)` and `runSandbox(snapshot)(app)` request the
services with the inferred `Needs["build"]` and `Needs["run"]` capabilities.

Image platforms accept `Containerfile.Capability` and `Resources.Capability`.
Sandbox platforms accept `Resources.Capability` and `Network.Capability`.
Each platform declares resource support independently. Snapshot capture uses
the `Capability` schema from `@trajs/env/build/Snapshot`.

## Image platform capabilities

Pass `Containerfile.Capability.literals` to support every Containerfile
capability, including future additions. Use `filter` to exclude specific
capabilities and list any supported build resources separately.

```ts
import { Containerfile } from "@trajs/env/build";
import { BuildImage } from "@trajs/env/platform";

const all = Containerfile.Capability.literals;
const platform = BuildImage.Platform({ capabilities: all, build });

const restricted = BuildImage.Platform({
  capabilities: [
    ...all.filter((c) => c !== "run.network.host" && c !== "copy.parents"),
    "resources.memory",
  ],
  build,
});
```

## Image build contexts

Pass the local files for a build to `image.build`. The same containerfile can
use a checkout during development and a prepared tar archive in CI.

```ts
import { BuildContext, Containerfile, Instruction } from "@trajs/env/build";
import { BuildImage } from "@trajs/env/platform";
import { Effect } from "effect";

const app = Containerfile.make("node:22", Instruction.copy(["."], "/app"));

const build = Effect.gen(function* () {
  const image = yield* BuildImage.BuildImage();
  const context = yield* BuildContext.directory("/work/app", { ignore: [".git", "node_modules"] });

  return yield* image.build(app, { context });
});
```

Use `yield* BuildContext.tar("/tmp/app.tar")` for an archive. Both constructors
and the schema decoder use the supplied `Path.Path` service to check for an
absolute path. Only directories take `ignore` patterns. Creating a context
performs no file I/O.

Omitting `context` is equivalent to passing `BuildContext.empty`. For example,
`image.build(Containerfile.make("alpine"))` needs no local files and never
defaults to the current working directory.

## Executing commands

Choose the service that supplies the operations your program uses.

| Service               | Contract                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `CommandEnv`          | Execute a program with an argument vector and return separate stdout and stderr bytes and an exit status. |
| `ShellEnv`            | Execute a shell script and return stdout and stderr as text with an exit status.                          |
| `ProcessEnv`          | Spawn a scoped process with byte streams, a stdin sink, `exit` and `cancel`.                              |
| `PtyEnv`              | Open a scoped terminal with a single output stream, input, resize, `exit` and `cancel`.                   |
| `ChildProcessSpawner` | Use Effect's `ChildProcessSpawner` directly, including pipelines, signals and extra file descriptors.     |

```ts
import { CommandEnv, ProcessEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

const check = CommandEnv.run({ program: "git", args: ["status", "--short"] });
const interactive = Effect.serviceOption(ProcessEnv.ProcessEnv);

const withCommand = (host: Layer.Layer<ProcessEnv.ProcessEnv>) =>
  CommandEnv.layer.pipe(Layer.provideMerge(host));
```

A backend can supply `CommandEnv.CommandEnv` alone. Given a `ProcessEnv` service,
`CommandEnv.make(host)` builds a command runner. `CommandEnv.layer` gets the
same service from the context. The runner sends EOF to stdin, drains stdout
and stderr concurrently and waits for exit inside a scope. Use `spawn` for
long-lived or unbounded output.

`ProcessEnv.layer` adapts Effect's spawner to the portable process contract.
`ChildProcess` and `ChildProcessSpawner` are re-exported directly from `effect/process`.

A nonzero exit is a result. `ExitStatus` distinguishes an observed
`Exited` or `Signaled` status, a numeric `ReportedCode` without a known
termination cause, confirmed `Cancelled` execution and an `Unknown` terminal
status. A failure to start or observe the execution fails with `ProcessError`.
Request cancellation with `yield* handle.cancel` and observe the outcome with
`yield* handle.exit`. Interrupting a wait alone gives no guarantee about the
remote execution.

Process RPC sends each stdin write before requesting more input. Normal
completion of the input stream sends EOF. Terminal input has no pipe EOF.

File, process, terminal and object writer handles belong to the RPC client
that opened them. Each server layer releases that client's handles on
disconnect.

## Running a WASI command

`Wasi.layer` binds one program name to a WASI Preview 1 command. It needs a
`WasmRuntime` and a matching pair of file system and file handle services.
Each spawn creates a new Wasm instance, descriptor table and set of pipes.

For in-memory files, provide `FileSystemEnv.layerMemory` to
`FileHandleEnv.layerMemory` so both services share the same files. For other
backends, use the corresponding file handle layer.

```ts
import { CommandEnv, FileHandleEnv, FileSystemEnv, Wasi } from "@trajs/env";
import { NodeWasm } from "@trajs/env-platform-node";
import { Effect, Layer } from "effect";

const files = FileHandleEnv.layerMemory.pipe(Layer.provideMerge(FileSystemEnv.layerMemory));

const run = (wasm: Uint8Array) => {
  const env = Wasi.layer("sed", { id: "sed:v1", wasm }).pipe(
    Layer.provide(NodeWasm.layer),
    Layer.provideMerge(files),
  );

  return Effect.gen(function* () {
    const fs = yield* FileSystemEnv.FileSystemEnv;
    yield* fs.write("/input", new TextEncoder().encode("one\n"));

    return yield* CommandEnv.run({ program: "sed", args: ["s/one/ONE/g", "/input"] });
  }).pipe(Effect.provide(env));
};
```

For interactive programs, get the service with `yield* ProcessEnv.ProcessEnv`
and call its `spawn` method. Drain stdout and stderr concurrently with stdin
and the exit effect. Closing the spawn scope or running `handle.cancel` cancels the
invocation and waits for outstanding host operations before closing files.

| Runtime layer                  | Execution          | Program input            |
| ------------------------------ | ------------------ | ------------------------ |
| `NodeWasm.layer`               | Node worker thread | Bytes or compiled module |
| `BunWasm.layer`                | Bun subprocess     | Bytes                    |
| `CloudflareWasm.layer(loader)` | Dynamic Worker     | Bytes or compiled module |

The WASI adapter requires JSPI. It preopens the supplied file system at `/`
and sets `PWD` to the validated working directory. Pass absolute paths to
programs that ignore `PWD`. The adapter supports standard streams, common
file and directory operations, arguments, environment, clocks and randomness.
Unsupported Preview 1 calls such as sockets and polling return `ENOSYS`.
Use a restricted file system when the program should see only a workspace.
The runtime does not impose CPU, storage or memory quotas.

Each process tracks its own renames. Open files are reopened at their new
paths with the same access and offset. If a file cannot be reopened, its
descriptor becomes invalid and the successful rename stands. Removing or
replacing a path invalidates descriptors for its previous contents. When
sharing a file system across processes, coordinate renames and replacements
externally. A process cannot track path changes made by other callers.

In a Durable Object, use `CloudflareWasm.layer(env.LOADER)` with a Worker
Loader binding and supply the workspace services on the calling side.

```ts
import {
  CloudflareWasm,
  DofsFileHandleEnv,
  DofsFileSystemEnv,
} from "@trajs/env-platform-cloudflare";

const files = Layer.merge(
  DofsFileSystemEnv.layer(workspace.fs),
  DofsFileHandleEnv.layer(workspace.provider()),
);

const commands = Wasi.layer("sed", { id: "sed:v1", wasm }).pipe(
  Layer.provide(CloudflareWasm.layer(env.LOADER)),
  Layer.provideMerge(files),
);
```

Use an immutable, versioned program ID. Worker Loader caches code by program
and adapter ID. Each invocation supplies its own RPC callback for file and
stream operations. Enable `rpc_dispose_cancels_call` on the caller for RPC
cancellation. Worker resource limits still govern CPU-bound code.

The `prepare` method on the Wasm runtime accepts trusted JavaScript
adapters. Adapter source defines `async function run(module, input, call)`.
It receives a compiled module, a string input and an asynchronous host
callback. Await each callback before starting the next and return a numeric
result. Keep adapter source under application control. Pass guest bytes
separately in the program.
