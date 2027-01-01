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

## Sandbox services

`runSandbox` returns a `SandboxId`. Use `Sandbox.require` to select the services
you need for a role. The resulting function connects to a new or existing ID.
For example, a preview needs only `PortEnv`.

```ts
import { sandboxConnection } from "@distilled.cloud/e2b";
import { E2BPortEnv } from "@trajs/env-platform-e2b";
import { RunSandbox, Sandbox } from "@trajs/env/platform";
import { getUrl, PortEnv } from "@trajs/env/PortEnv";
import { Effect } from "effect";

const Run = RunSandbox.role("Run");

const preview = (id: Sandbox.SandboxId) =>
  Effect.gen(function* () {
    const connect = yield* Sandbox.require(Run, PortEnv);
    const sandbox = yield* connect(id);

    return yield* getUrl(3000).pipe(Effect.setContext(sandbox.services));
  }).pipe(Effect.scoped);

const e2b = Sandbox.layer(Run, {
  connect: (id) => sandboxConnection({ sandboxId: id }),
  services: [Sandbox.service(PortEnv, E2BPortEnv.layer)],
});

const url = preview(Sandbox.SandboxId.make("demo")).pipe(Effect.provide(e2b));
```

When creating a sandbox, yield `Sandbox.require` before `runSandbox` to check the
role's registered services before allocating resources. A provider can register
more services than the caller requests. Only the selected adapters run, sharing
one connection per call to `connect`. Keep their use inside the connection scope.

Pass several keys to request them together, as in
`Sandbox.require(Run, CommandEnv, FileSystemEnv)`. The result of connecting is a
`Sandbox<CommandEnv | FileSystemEnv>`. For a conditional list of keys, the type
only guarantees services present in every branch. Use `Context.getOption` on
`sandbox.services` to check for the others.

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
  CommandEnv.layerProcessEnv.pipe(Layer.provideMerge(host));
```

A backend can supply `CommandEnv.CommandEnv` alone. `CommandEnv.layerProcessEnv` builds a
command runner from the `ProcessEnv` in context. The runner sends EOF to stdin, drains stdout
and stderr concurrently and waits for exit inside a scope. Use `spawn` for
long-lived or unbounded output.

`ProcessEnv.layerChildProcessSpawner` adapts Effect's spawner to the portable process contract.
`ChildProcess` and `ChildProcessSpawner` are re-exported directly from `effect/process`.

A nonzero exit is a result. `ExitStatus` distinguishes an observed
`Exited` or `Signaled` status, a numeric `ReportedCode` without a known
termination cause, confirmed `Cancelled` execution and an `Unknown` terminal
status. A failure to start or observe the execution fails with `ProcessError`.
Request cancellation with `yield* handle.cancel` and observe the outcome with
`yield* handle.exit`. Interrupting a wait alone gives no guarantee about the
remote execution.

## Workspace files

Use `FileSystemEnv` to share files between tools in one workspace. Paths use
`/` and are relative to the workspace root. Use `.` to list the root. When
providing commands alongside file access, use the same root as their default
working directory.

```ts
import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";

const save = Effect.gen(function* () {
  yield* FileSystemEnv.writeFileString("snippets/check.mjs", "console.log(6 * 7)");
  return yield* FileSystemEnv.readDirectory("snippets");
});
```

| Operation               | Contract                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `readFile(path)`        | Read the complete contents as a `Uint8Array`.                                                                                        |
| `writeFile(path, data)` | Create missing parents and create or replace the file, including for empty data.                                                     |
| `readDirectory(path)`   | List direct children in unspecified order. Each entry has a name, a type (`file`, `directory` or `other`) and an optional byte size. |
| `makeDirectory(path)`   | Create missing parents and succeed if the directory already exists.                                                                  |
| `remove(path)`          | Recursively remove the entry and its contents. A missing path succeeds. Removing the workspace root is forbidden.                    |
| `exists(path)`          | Probe the path without reading file contents. Permission and transport errors propagate.                                             |

`readFileString` and `writeFileString` use UTF-8. Whole-file operations
buffer the contents in memory. Use `FileTransferEnv` for large outputs.
A failed or interrupted write may leave a partial file.

`FileSystemEnv.layerFileSystem` adapts Effect's `FileSystem` using its current
working directory. It rejects absolute paths, backslashes, NUL and `..`
segments. The underlying filesystem controls symlink resolution and isolation.
Adapters must reject incomplete listings if they cannot fetch all pages.

## Opening files

Use `FileSystemEnv` for operations by path. Use `FileEnv.open` to read and
write ranges of one file. The provider releases the file when the scope ends.

```ts
import { FileEnv } from "@trajs/env";
import { Effect } from "effect";

const readHeader = Effect.gen(function* () {
  const file = yield* FileEnv.open("data.bin");
  return yield* file.readAlloc(16, { position: 0 });
}).pipe(Effect.scoped);

const append = (data: Uint8Array) =>
  Effect.gen(function* () {
    const file = yield* FileEnv.open("data.bin", { access: "update" });
    yield* file.write(data, { position: "end" });
  }).pipe(Effect.scoped);
```

| `access`         | Existing file             | Missing file         |
| ---------------- | ------------------------- | -------------------- |
| `read` (default) | Open for reading          | `FileSystemNotFound` |
| `update`         | Preserve contents         | `FileSystemNotFound` |
| `create`         | `FileSystemAlreadyExists` | Create an empty file |
| `replace`        | Clear contents on open    | Create an empty file |

All operations use `FileSystemError`. Only `read` forbids writes and
truncation, which fail with `FileSystemPermissionDenied`.

A `File` is a `Bytes` source. Each read starts at the requested byte position
or at zero. Use `file.stream({ offset, bytesToRead })` for a range or
`BytesCursor.make(file)` from `@trajs/bytes` for sequential reads.
`write` writes the entire buffer at an absolute byte position or at the
current end of the file. It gives no atomicity guarantee across writers.
`truncate(length)` sets the file length in bytes.

## Streaming file transfers

A sandbox can provide `FileTransferEnv` on its own. `download` streams a file
as `Uint8Array` chunks. `upload` consumes chunks in order, so a transfer can
start writing before the download finishes.

```ts
import { FileTransferEnv } from "@trajs/env/FileTransferEnv";
import { Stream } from "effect";

const copy = (from: string, to: string) =>
  FileTransferEnv.use((files) => files.download(from).pipe(Stream.run(files.upload(to))));
```

An upload creates or replaces the destination, even for an empty stream.
It succeeds once the provider finishes writing. Both operations report
`FileSystemError`. A failed or interrupted upload may leave a partial file.

## Port URLs

Resolve the external URL of a service in the current sandbox with a port number
from 1 to 65535.

```ts
import { PortEnv } from "@trajs/env";
import { Effect } from "effect";

const preview = Effect.gen(function* () {
  const url = yield* PortEnv.getUrl(3000);
  return url.href;
});
```

The provider can derive the URL or look up an existing route or tunnel. If the
port needs to be exposed first, the provider returns `PortError.notExposed(port)`.
Looking up a URL leaves access settings unchanged. The service may still require
authentication or be starting up.
