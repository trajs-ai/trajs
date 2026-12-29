# @trajs/env-platform-e2b

The package root exports all five modules and loads both Alchemy peers.
Without Alchemy, import the SDK modules from their individual subpaths.

| Module                    | Service                     |
| ------------------------- | --------------------------- |
| `E2BProcessEnv`           | `ProcessEnv`                |
| `E2BBuildImage`           | `BuildImage`                |
| `E2BCreateSandbox`        | `CreateSandbox`             |
| `E2BAlchemyBuildImage`    | `BuildImage` via Alchemy    |
| `E2BAlchemyCreateSandbox` | `CreateSandbox` via Alchemy |

## Create a sandbox

Bind a platform to a role in your app with `CreateSandbox.layer(Run, platform)`.
Use `CreateSandbox.layer(platform)` for the default role. The same pattern
applies to `BuildImage.layer`.

This example reads `E2B_API_KEY` from the environment and returns the sandbox
ID. You can also pass a snapshot from `E2BBuildImage` in place of `base`.

```ts
import { CredentialsFromEnv } from "@distilled.cloud/e2b/Credentials";
import * as E2BCreateSandbox from "@trajs/env-platform-e2b/E2BCreateSandbox";
import { Network, Snapshot } from "@trajs/env/build";
import { CreateSandbox } from "@trajs/env/platform";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const Run = CreateSandbox.role("Run");

const live = E2BCreateSandbox.platform.pipe(
  Effect.map((platform) => CreateSandbox.layer(Run, platform)),
  Layer.unwrap,
  Layer.provide(Layer.merge(CredentialsFromEnv, FetchHttpClient.layer)),
);

const create = Effect.gen(function* () {
  const sandbox = yield* CreateSandbox.CreateSandbox(Run, "network.egress.block");

  return yield* sandbox.create(Snapshot.make("base"))({
    network: Network.make(Network.blockEgress()),
  });
}).pipe(Effect.provide(live));
```

CPU and memory overrides must fit the template's sizing limits. E2B accepts
addresses and domains in outbound allow rules, and only IP addresses and CIDRs
in deny rules.

## Alchemy

Install `alchemy` and `@alchemy.run/e2b` in the app that declares your stack.
Add `E2B.providers()` to the stack's providers and configure
[E2B credentials](https://alchemy.run/e2b/setup).

### Deploy a template

Declare a template once and pass the resource to `E2B.CreateSandbox(agent)` in
the host's initialization effect.

```ts
import { E2BAlchemyBuildImage } from "@trajs/env-platform-e2b";
import { Instruction, Containerfile } from "@trajs/env/build";

const source = Containerfile.make(
  "node:22-bookworm",
  Instruction.run("node -v"),
  Instruction.workdir("/app"),
);
const agent = E2BAlchemyBuildImage.template("Agent", source);
```

### Build and create at runtime

Acquire both services during host initialization. Run `build` once and reuse
its snapshot with `create(snapshot)` in request handlers. Alchemy adds
ownership metadata to each sandbox. Deploying these bindings requires an E2B
access token.

```ts
import * as E2B from "@alchemy.run/e2b";
import { E2BAlchemyBuildImage, E2BAlchemyCreateSandbox } from "@trajs/env-platform-e2b";
import { Instruction, Instructions, type Snapshot, Containerfile } from "@trajs/env/build";
import { BuildImage, CreateSandbox } from "@trajs/env/platform";
import { Effect, Layer } from "effect";

const setup = Instructions.make(Instruction.workdir("/app"), Instruction.user("node"));
const source = Containerfile.make("node:22-bookworm", Instruction.run("node -v")).pipe(
  Containerfile.append(setup),
);

const services = Effect.gen(function* () {
  const image = yield* E2BAlchemyBuildImage.platform({ name: "agent" });
  const sandbox = yield* E2BAlchemyCreateSandbox.platform;

  return Layer.merge(BuildImage.layer(image), CreateSandbox.layer(sandbox));
}).pipe(Layer.unwrap, Layer.provide(Layer.merge(E2B.CreateTemplateHttp, E2B.CreateSandboxHttp)));

const init = Effect.gen(function* () {
  const image = yield* BuildImage.BuildImage();
  const sandbox = yield* CreateSandbox.CreateSandbox();

  return {
    build: image.build(source),
    create: (snapshot: Snapshot) => sandbox.create(snapshot)({}),
  };
}).pipe(Effect.provide(services));
```

### Build options

At deploy time, templates without `COPY` use an inline Dockerfile and support
`RUN`, `USER` and `WORKDIR`. Runtime builds and templates with `COPY` use
Alchemy's native file and command lists. These accept zero or more `COPY`
instructions followed by zero or more `RUN` instructions. For each `COPY`,
supply a `files({ src, dest, context })` callback that returns an Effect
of in-memory files with absolute destination paths and contents. Alchemy handles
archiving and uploads. Both paths support CPU count, memory, private registries,
a tag, and startup and readiness commands.

Both E2B adapters pass the [build context](../../core/README.md#image-build-contexts)
to `files`. The callback selects the requested sources from the directory or tar
archive and applies `context.ignore` for a directory. With `BuildContext.empty`,
the callback can supply generated files without reading the working directory.

Pass `strict: false` to `template` or `platform` to skip the official E2B CPU and
memory validation for compatible non-official servers. It defaults to `true`.
