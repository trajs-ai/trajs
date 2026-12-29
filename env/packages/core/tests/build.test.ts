import {
  BuildContext,
  Containerfile,
  Instruction,
  Instructions,
  Mount,
  Resources,
  Snapshot,
  Template,
} from "@trajs/env/build";
import { Effect, Schema } from "effect";
import { expect, expectTypeOf, test } from "vite-plus/test";

import * as BuildImage from "#/platform/BuildImage.ts";

test("constructs and renders a single instruction", () => {
  const run = Instruction.run("node -v", { network: "none" });

  expect(run).toEqual({ _tag: "Run", cmd: "node -v", network: "none" });
  expect(Instruction.render(run)).toBe("RUN --network=none node -v");
  expect(Instruction.requirements(run)).toEqual(["run.network.none"]);
  expect(() => Instruction.expose(1.5)).toThrow();
});

test("appends reusable instructions after the initial commands and combines their requirements", () => {
  const setup = Instructions.make(Instruction.copy(["."], "/app", { link: true }));
  const instructions = Instructions.make(setup, Instruction.user("node"));

  const base = Containerfile.make(
    "alpine",
    Instruction.workdir("/app"),
    Instruction.run("node -v", { network: "none" }),
  );

  const containerfile = base.pipe(Containerfile.append(instructions));

  expectTypeOf(base).toEqualTypeOf<Containerfile.Containerfile<"run.network.none">>();
  expectTypeOf(containerfile).toEqualTypeOf<
    Containerfile.Containerfile<"run.network.none" | "copy.link">
  >();
  expect(Containerfile.requirements(containerfile)).toEqual(["copy.link", "run.network.none"]);
  expect(containerfile.instructions.map((instruction) => instruction._tag)).toEqual([
    "Workdir",
    "Run",
    "Copy",
    "User",
  ]);
  expect(base.instructions).toHaveLength(2);
  expect(setup.instructions).toHaveLength(1);
  expect(instructions.instructions).toHaveLength(2);
});

test("renders global arguments before the first stage only", () => {
  const containerfile = Containerfile.make(
    { image: "alpine", name: "builder" },
    Instruction.arg("LOCAL"),
    Instruction.arg("VERSION", { default: "1", global: true }),
    Instruction.stage("scratch"),
    Instruction.arg("TARGET", { global: true }),
  );

  expect(Containerfile.toContainerfile(containerfile)).toBe(
    ["ARG VERSION=1", "ARG TARGET", "FROM alpine AS builder", "ARG LOCAL", "FROM scratch", ""].join(
      "\n",
    ),
  );
});

test("renders every instruction in order", () => {
  const containerfile = Containerfile.make(
    "ubuntu:24.04",
    Instruction.run("echo hello"),
    Instruction.env({ B: "2", A: "1" }),
    Instruction.copy(["./src"], "/app"),
    Instruction.workdir("/app"),
    Instruction.user("nobody"),
  );

  expect(Containerfile.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN echo hello",
      'ENV A="1" B="2"',
      'COPY ["./src","/app"]',
      "WORKDIR /app",
      "USER nobody",
      "",
    ].join("\n"),
  );
});

test("leaves the base image command untouched", () => {
  const containerfile = Containerfile.make("alpine:latest");

  expectTypeOf(containerfile).toEqualTypeOf<Containerfile.Containerfile<never>>();
  expect(Containerfile.toContainerfile(containerfile)).toBe("FROM alpine:latest\n");
  expect(Schema.encodeSync(Containerfile.Containerfile)(containerfile)).not.toHaveProperty("start");
});

test("copies several sources to one destination", () => {
  const containerfile = Containerfile.make(
    "alpine:latest",
    Instruction.copy(["./a", "./b"], "/app"),
  );

  expect(Containerfile.toContainerfile(containerfile)).toContain('COPY ["./a","./b","/app"]');
});

test("renders the parameters a backend has to be capable of", () => {
  const containerfile = Containerfile.make(
    "ubuntu:24.04",
    Instruction.run("npm ci", {
      mounts: [
        Mount.cache("/root/.npm", { id: "npm", sharing: "locked" }),
        Mount.tmpfs("/tmp", { size: "1g" }),
      ],
      network: "none",
    }),
    Instruction.copy(["./src"], "/app", { chown: "1000:1000", chmod: "0755", link: true }),
  );

  expect(Containerfile.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN --mount=type=cache,target=/root/.npm,id=npm,sharing=locked --mount=type=tmpfs,target=/tmp,size=1g --network=none npm ci",
      'COPY --chown=1000:1000 --chmod=0755 --link ["./src","/app"]',
      "",
    ].join("\n"),
  );
});

test("requires a capability for every parameter a containerfile names", () => {
  const containerfile = Containerfile.make(
    "ubuntu:24.04",
    Instruction.copy(["./a"], "/a", { chmod: "0755" }),
    Instruction.copy(["./b"], "/b", { chmod: "0644", link: true }),
    Instruction.run("npm ci", {
      mounts: [Mount.cache("/root/.npm"), Mount.tmpfs("/tmp")],
      network: "host",
    }),
  );

  expectTypeOf(containerfile).toEqualTypeOf<
    Containerfile.Containerfile<
      "copy.chmod" | "copy.link" | "run.mount.cache" | "run.mount.tmpfs" | "run.network.host"
    >
  >();
  expect(Containerfile.requirements(containerfile)).toEqual([
    "copy.chmod",
    "copy.link",
    "run.mount.cache",
    "run.mount.tmpfs",
    "run.network.host",
  ]);
});

test("requires nothing for a statement without parameters", () => {
  const containerfile = Containerfile.make(
    "alpine:latest",
    Instruction.run("echo hello"),
    Instruction.copy(["./a"], "/a", { link: false }),
    Instruction.workdir("/a"),
    Instruction.user("nobody"),
  );

  expectTypeOf(containerfile).toEqualTypeOf<Containerfile.Containerfile<never>>();
  expect(Containerfile.requirements(containerfile)).toEqual([]);
});

test("requires persistence for a variable of the image", () => {
  const containerfile = Containerfile.make("alpine:latest", Instruction.env({ A: "1" }));

  expect(Containerfile.requirements(containerfile)).toEqual(["env.persist"]);
});

test("builds different startup configurations from the same image description", async () => {
  const containerfile = Containerfile.make("alpine:latest");
  const buildResources = Resources.make(Resources.cpuCount(2));
  const template = Template.make({
    containerfile,
    buildResources,
    resources: Resources.make(Resources.memory("2 GiB")),
    start: { cmd: ["nginx"], ready: { _tag: "Port", port: 80 } },
  });

  expect(Template.requirements(template)).toEqual({
    build: ["resources.cpuCount"],
    run: ["resources.memory"],
  });

  const builds: Array<BuildImage.BuildOptions> = [];
  const platform = BuildImage.Platform({
    capabilities: ["resources.cpuCount"],
    build: (source, options) => {
      expect(source).toBe(containerfile);
      builds.push(options);

      return Effect.succeed(Snapshot.make("example:v1"));
    },
  });

  await Effect.gen(function* () {
    const image = yield* BuildImage.BuildImage(BuildImage.DefaultRole, "resources.cpuCount");

    yield* image.build(containerfile);
    yield* image.buildFromTemplate(template, { tag: "web" });
  }).pipe(Effect.provide(BuildImage.layer(platform)), Effect.runPromise);

  expect(builds[0].start).toBeUndefined();
  expect(builds[1]).toEqual({
    tag: "web",
    context: BuildContext.empty,
    resources: buildResources,
    start: { cmd: ["nginx"], ready: { _tag: "Port", port: 80 } },
  });
  expect(Containerfile.toContainerfile(containerfile)).toBe("FROM alpine:latest\n");
});

test("validates startup and readiness when making a template", () => {
  const containerfile = Containerfile.make("alpine");
  const make = (start: Template.Build["start"]) => Template.make({ containerfile, start });

  expect(make(undefined).start).toBeUndefined();
  expect(() => make({ cmd: [""] })).toThrow();
  expect(() => make({ cmd: ["app"], ready: { _tag: "Command", cmd: [""] } })).toThrow();
  expect(() => make({ cmd: ["app"], ready: { _tag: "Port", port: 65536 } })).toThrow();
  expect(() => make({ cmd: ["app"], ready: { _tag: "Delay", seconds: -1 } })).toThrow();
  expect(() =>
    make({ cmd: ["app"], ready: { _tag: "URL", url: "http://localhost", status: 600 } }),
  ).toThrow();
});

test("lowers recipes to base instructions", () => {
  const containerfile = Containerfile.make(
    "ubuntu:24.04",
    Instruction.aptInstall("git", "ripgrep"),
    Instruction.gitClone("https://example.com/repo.git", { branch: "main", dest: "/src" }),
    Instruction.available("git", "rg"),
  );

  expect(Containerfile.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends 'git' 'ripgrep' && rm -rf /var/lib/apt/lists/*",
      "RUN git clone --branch='main' 'https://example.com/repo.git' '/src'",
      "RUN command -v 'git' && command -v 'rg'",
      "",
    ].join("\n"),
  );
});

test("quotes an interpolated value that carries a quote", () => {
  const containerfile = Containerfile.make("alpine:latest", Instruction.available("a'b"));

  expect(Containerfile.toContainerfile(containerfile)).toContain("RUN command -v 'a'\\''b'");
});

test("refuses a containerfile the image platform lacks capabilities for", async () => {
  const platform = BuildImage.Platform({
    capabilities: [],
    build: () => Effect.die(new Error("the backend ran")),
  });

  const built = Containerfile.make(
    "alpine:latest",
    Instruction.copy(["./a"], "/a", { chmod: "0755" }),
  );

  const encoded = Schema.encodeSync(Containerfile.Containerfile)(built);
  const decoded = Schema.decodeSync(Containerfile.Containerfile)(encoded);

  expect(Containerfile.toContainerfile(decoded)).toBe(Containerfile.toContainerfile(built));

  const error = await Effect.runPromise(
    Effect.flip(
      BuildImage.BuildImage().pipe(
        Effect.flatMap((image) => image.build(decoded)),
        Effect.provide(BuildImage.layer(platform)),
      ),
    ),
  );

  expect(error.reason._tag).toBe("BuildUnsupported");
  expect(error.reason).toMatchObject({ missing: ["copy.chmod"] });
});

test("builds a containerfile the image platform is capable of", async () => {
  const platform = BuildImage.Platform({
    capabilities: ["copy.chmod"],
    build: (containerfile) => Effect.succeed(Snapshot.make(`${containerfile.image}:v1`)),
  });

  const containerfile = Containerfile.make(
    "alpine:latest",
    Instruction.copy(["./a"], "/a", { chmod: "0755" }),
  );

  const snapshot = await Effect.runPromise(
    BuildImage.BuildImage(BuildImage.DefaultRole, "copy.chmod").pipe(
      Effect.flatMap((image) => image.build(containerfile)),
      Effect.provide(BuildImage.layer(platform)),
    ),
  );

  expect(snapshot).toBe("alpine:latest:v1");
});
