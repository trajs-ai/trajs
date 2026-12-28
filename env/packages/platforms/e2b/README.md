# @trajs/env-platform-e2b

Modules use the E2B prefix followed by the service name. An optional
integration name goes between them.

| Module                 | Service                  | Import path                                    |
| ---------------------- | ------------------------ | ---------------------------------------------- |
| `E2BProcessEnv`        | `ProcessEnv`             | `@trajs/env-platform-e2b`                      |
| `E2BBuildImage`        | `BuildImage`             | `@trajs/env-platform-e2b`                      |
| `E2BAlchemyBuildImage` | `BuildImage` via Alchemy | `@trajs/env-platform-e2b/E2BAlchemyBuildImage` |

## Alchemy

Install `alchemy` and `@alchemy.run/e2b` in the app that declares your stack. Both
are optional peers. Add `E2B.providers()` to the stack's providers and configure
[E2B credentials](https://alchemy.run/e2b/setup).

Declare a template once and pass the resource to `E2B.CreateSandbox(agent)` in
the host's initialization effect.

```ts
import * as E2B from "@alchemy.run/e2b";
import * as E2BAlchemyBuildImage from "@trajs/env-platform-e2b/E2BAlchemyBuildImage";
import { Template } from "@trajs/env/build";

const source = Template.make("node:22-bookworm", Template.run("node -v"));
const agent = E2BAlchemyBuildImage.template("Agent", source);
```

For builds requested at runtime, acquire the service during host initialization.
Run the returned `build` effect in a request handler. Deploying this binding
requires an E2B access token.

```ts
import { BuildImage } from "@trajs/env/platform";
import { Effect, Layer } from "effect";

const live = E2BAlchemyBuildImage.layer({ name: "agent" }).pipe(
  Layer.provide(E2B.CreateTemplateHttp),
);

const init = Effect.gen(function* () {
  const image = yield* BuildImage.BuildImage().pipe(Effect.provide(live));
  return { build: image.build(source) };
});
```

At deploy time, templates without `COPY` use an inline Dockerfile and support
`RUN`, `USER` and `WORKDIR`. Runtime builds and templates with `COPY` use
Alchemy's native file and command lists. These accept zero or more `COPY`
instructions followed by zero or more `RUN` instructions. For each `COPY`,
supply a `files({ src, dest, context, ignore })` callback that returns an Effect
of in-memory files with absolute destination paths and contents. Alchemy handles
archiving and uploads. Both paths support CPU count, memory, private registries,
a tag, and startup and readiness commands.

Pass `strict: false` to `template` or `layer` to skip the official E2B CPU and
memory validation for compatible non-official servers. It defaults to `true`.
