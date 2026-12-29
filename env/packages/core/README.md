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
