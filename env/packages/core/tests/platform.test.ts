import { SandboxPlatform } from "@trajs/env/platform";
import { Context, Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";

import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";
import { Snapshot } from "#/build/Snapshot.ts";

test("provides a platform with a capability superset to a sandbox role", async () => {
  const Run = SandboxPlatform.role("Run");

  const platform = SandboxPlatform.Platform({
    capabilities: [
      "resources.cpuCount",
      "resources.gpuCount",
      "network.egress.block",
      "network.ingress.public",
    ],
    create:
      (snapshot) =>
      ({ resources, network }) =>
        Effect.succeed(`${snapshot}:${resources?.cpuCount}:${network?.egress?.default}`),
  });

  const program = Effect.gen(function* () {
    const sandbox = yield* SandboxPlatform.Service(
      Run,
      "resources.cpuCount",
      "network.egress.block",
    );

    return yield* sandbox.create(Snapshot.make("ubuntu:latest"))({
      resources: Resources.make().pipe(Resources.cpuCount(2)),
      network: Network.make().pipe(Network.blockEgress()),
    });
  });

  const result = await Effect.runPromise(
    program.pipe(Effect.provide(SandboxPlatform.layer(Run, platform))),
  );

  const gpuService = SandboxPlatform.Service(Run, "resources.gpuCount");

  const cpuLayer = SandboxPlatform.layer(
    Run,
    SandboxPlatform.Platform({
      capabilities: ["resources.cpuCount"],
      create: () => () => Effect.succeed("cpu"),
    }),
  );

  const unresolved: Effect.Effect<string, Error, typeof gpuService.Identifier> = gpuService.pipe(
    Effect.flatMap((sandbox) => sandbox.create(Snapshot.make("gpu"))({})),
    Effect.provide(cpuLayer),
  );

  const cpuOnly = SandboxPlatform.Service(Run, "resources.cpuCount");

  const unsupportedOptions = cpuOnly.pipe(
    Effect.flatMap((sandbox) =>
      sandbox.create(Snapshot.make("cpu"))({
        // @ts-expect-error CPU-only requirements do not admit GPU resources
        resources: Resources.make().pipe(Resources.gpuCount(1)),
      }),
    ),
  );

  expect(unresolved).toBeDefined();
  expect(unsupportedOptions).toBeDefined();
  expect(result).toBe("ubuntu:latest:2:deny");
});

test("keeps sandbox roles distinct while reusing a role name", async () => {
  const Run = SandboxPlatform.role("Run");
  const Grade = SandboxPlatform.role("Grade");

  const runPlatform = SandboxPlatform.Platform({
    capabilities: ["resources.cpuCount"],
    create: () => () => Effect.succeed("run"),
  });

  const gradePlatform = SandboxPlatform.Platform({
    capabilities: ["resources.cpuCount"],
    create: () => () => Effect.succeed("grade"),
  });

  const program = Effect.gen(function* () {
    const run = yield* SandboxPlatform.Service(Run, "resources.cpuCount");
    const grade = yield* SandboxPlatform.Service(Grade, "resources.cpuCount");

    return [
      yield* run.create(Snapshot.make("run"))({
        resources: Resources.make().pipe(Resources.cpuCount(1)),
      }),
      yield* grade.create(Snapshot.make("grade"))({
        resources: Resources.make().pipe(Resources.cpuCount(1)),
      }),
    ];
  });

  const result = await Effect.runPromise(
    program.pipe(
      Effect.provide(
        Layer.merge(
          SandboxPlatform.layer(Run, runPlatform),
          SandboxPlatform.layer(Grade, gradePlatform),
        ),
      ),
    ),
  );

  expect(SandboxPlatform.Service(Run, "resources.cpuCount").key).toBe(
    SandboxPlatform.Service(SandboxPlatform.role("Run"), "resources.cpuCount").key,
  );
  expect(result).toEqual(["run", "grade"]);
});

test("checks capability requirements at runtime", async () => {
  const Run = SandboxPlatform.role("Run");

  const platform = SandboxPlatform.Platform({
    capabilities: ["resources.cpuCount"],
    create: () => () => Effect.succeed("run"),
  });

  const context = await Effect.runPromise(
    Effect.scoped(Layer.build(SandboxPlatform.layer(Run, platform))),
  );

  const sandbox = Context.getUnsafe(context, SandboxPlatform.Service(Run, "resources.gpuCount"));

  expect(sandbox).toBeDefined();

  if (sandbox === undefined) return;

  const result = await Effect.runPromiseExit(
    sandbox.create(Snapshot.make("run"))({
      resources: Resources.make().pipe(Resources.gpuCount(1)),
    }),
  );

  expect(result._tag).toBe("Failure");
});
