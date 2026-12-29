# @trajs/env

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
