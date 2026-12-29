import { Instruction, Instructions, Mount, Snapshot, Template } from "@trajs/env/build";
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

  const base = Template.make(
    "alpine",
    Instruction.workdir("/app"),
    Instruction.run("node -v", { network: "none" }),
  );

  const template = base.pipe(Template.append(instructions));

  expectTypeOf(base).toEqualTypeOf<Template.Template<"run.network.none">>();
  expectTypeOf(template).toEqualTypeOf<Template.Template<"run.network.none" | "copy.link">>();
  expect(Template.requirements(template)).toEqual(["copy.link", "run.network.none"]);
  expect(template.instructions.map((instruction) => instruction._tag)).toEqual([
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
  const template = Template.make(
    { image: "alpine", name: "builder" },
    Instruction.arg("LOCAL"),
    Instruction.arg("VERSION", { default: "1", global: true }),
    Instruction.stage("scratch"),
    Instruction.arg("TARGET", { global: true }),
  );

  expect(Template.toContainerfile(template)).toBe(
    [
      "ARG VERSION=1",
      "ARG TARGET",
      "FROM alpine AS builder",
      "ARG LOCAL",
      "FROM scratch",
      'CMD ["sleep","infinity"]',
      "",
    ].join("\n"),
  );
});

test("renders every instruction in order, then the start command", () => {
  const containerfile = Template.make(
    "ubuntu:24.04",
    Instruction.run("echo hello"),
    Instruction.env({ B: "2", A: "1" }),
    Instruction.copy(["./src"], "/app"),
    Instruction.workdir("/app"),
    Instruction.user("nobody"),
  ).pipe(Template.start(["node", "app.js"]));

  expect(Template.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN echo hello",
      'ENV A="1" B="2"',
      'COPY ["./src","/app"]',
      "WORKDIR /app",
      "USER nobody",
      'CMD ["node","app.js"]',
      "",
    ].join("\n"),
  );
});

test("keeps a sandbox alive when the template names no start command", () => {
  const template = Template.make("alpine:latest");

  expectTypeOf(template).toEqualTypeOf<Template.Template<never>>();
  expect(Template.toContainerfile(template)).toBe('FROM alpine:latest\nCMD ["sleep","infinity"]\n');
});

test("copies several sources to one destination", () => {
  const containerfile = Template.make("alpine:latest", Instruction.copy(["./a", "./b"], "/app"));

  expect(Template.toContainerfile(containerfile)).toContain('COPY ["./a","./b","/app"]');
});

test("renders the parameters a backend has to be capable of", () => {
  const containerfile = Template.make(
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

  expect(Template.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN --mount=type=cache,target=/root/.npm,id=npm,sharing=locked --mount=type=tmpfs,target=/tmp,size=1g --network=none npm ci",
      'COPY --chown=1000:1000 --chmod=0755 --link ["./src","/app"]',
      'CMD ["sleep","infinity"]',
      "",
    ].join("\n"),
  );
});

test("requires a capability for every parameter a template names", () => {
  const template = Template.make(
    "ubuntu:24.04",
    Instruction.copy(["./a"], "/a", { chmod: "0755" }),
    Instruction.copy(["./b"], "/b", { chmod: "0644", link: true }),
    Instruction.run("npm ci", {
      mounts: [Mount.cache("/root/.npm"), Mount.tmpfs("/tmp")],
      network: "host",
    }),
  );

  expectTypeOf(template).toEqualTypeOf<
    Template.Template<
      "copy.chmod" | "copy.link" | "run.mount.cache" | "run.mount.tmpfs" | "run.network.host"
    >
  >();
  expect(Template.requirements(template)).toEqual([
    "copy.chmod",
    "copy.link",
    "run.mount.cache",
    "run.mount.tmpfs",
    "run.network.host",
  ]);
});

test("requires nothing for a statement without parameters", () => {
  const template = Template.make(
    "alpine:latest",
    Instruction.run("echo hello"),
    Instruction.copy(["./a"], "/a", { link: false }),
    Instruction.workdir("/a"),
    Instruction.user("nobody"),
  );

  expectTypeOf(template).toEqualTypeOf<Template.Template<never>>();
  expect(Template.requirements(template)).toEqual([]);
});

test("requires persistence for a variable of the image", () => {
  const template = Template.make("alpine:latest", Instruction.env({ A: "1" }));

  expect(Template.requirements(template)).toEqual(["env.persist"]);
});

test("keeps readiness on the template without requiring it from the image platform", async () => {
  const plain = Template.make("alpine:latest").pipe(Template.start(["nginx"]));

  const ready = plain.pipe(
    Template.start(["nginx"], { ready: { cmd: ["curl", "-sf", "http://localhost:80"] } }),
  );

  expect(Template.requirements(plain)).toEqual([]);
  expect(Template.requirements(ready)).toEqual([]);
  expect(Template.toContainerfile(ready)).toBe(Template.toContainerfile(plain));

  let start: typeof ready.start | undefined;

  const platform = BuildImage.Platform({
    capabilities: [],
    build: (template) => {
      start = template.start;

      return Effect.succeed(Snapshot.make("example:v1"));
    },
  });

  const snapshot = await Effect.runPromise(
    BuildImage.BuildImage().pipe(
      Effect.flatMap((image) => image.build(ready)),
      Effect.provide(BuildImage.layer(platform)),
    ),
  );

  expect(start).toEqual({
    cmd: ["nginx"],
    ready: { cmd: ["curl", "-sf", "http://localhost:80"] },
  });
  expect(snapshot).toBe("example:v1");
});

test("builds ready probes for common readiness checks", async () => {
  expect(Template.waitForFile("/tmp/ready")).toEqual({ cmd: ["test", "-f", "/tmp/ready"] });
  expect(Template.waitForProcess("nginx")).toEqual({ cmd: ["pgrep", "nginx"] });
  expect(Template.waitForPort(3000)).toEqual({
    cmd: ["sh", "-c", '[ -n "$(ss -Htuln sport = :3000)" ]'],
  });
  expect(Template.waitForURL("http://localhost:3000/health")).toEqual({
    cmd: [
      "sh",
      "-c",
      'curl -s -o /dev/null -w "%{http_code}" \'http://localhost:3000/health\' | grep -q "200"',
    ],
  });
  expect(Template.waitForURL("http://localhost:3000/health", 204)).toEqual({
    cmd: [
      "sh",
      "-c",
      'curl -s -o /dev/null -w "%{http_code}" \'http://localhost:3000/health\' | grep -q "204"',
    ],
  });
  expect(Template.waitForTimeout(10)).toEqual({ cmd: ["sleep", "10"] });

  const platform = BuildImage.Platform({
    capabilities: [],
    build: () => Effect.succeed(Snapshot.make("example:v1")),
  });

  const snapshot = await Effect.runPromise(
    BuildImage.BuildImage().pipe(
      Effect.flatMap((image) =>
        image.build(
          Template.make("alpine:latest").pipe(
            Template.start(["nginx"], { ready: Template.waitForPort(80) }),
          ),
        ),
      ),
      Effect.provide(BuildImage.layer(platform)),
    ),
  );

  expect(snapshot).toBe("example:v1");
});

test("lowers recipes to base instructions", () => {
  const containerfile = Template.make(
    "ubuntu:24.04",
    Instruction.aptInstall("git", "ripgrep"),
    Instruction.gitClone("https://example.com/repo.git", { branch: "main", dest: "/src" }),
    Instruction.available("git", "rg"),
  );

  expect(Template.toContainerfile(containerfile)).toBe(
    [
      "FROM ubuntu:24.04",
      "RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends 'git' 'ripgrep' && rm -rf /var/lib/apt/lists/*",
      "RUN git clone --branch='main' 'https://example.com/repo.git' '/src'",
      "RUN command -v 'git' && command -v 'rg'",
      'CMD ["sleep","infinity"]',
      "",
    ].join("\n"),
  );
});

test("quotes an interpolated value that carries a quote", () => {
  const containerfile = Template.make("alpine:latest", Instruction.available("a'b"));

  expect(Template.toContainerfile(containerfile)).toContain("RUN command -v 'a'\\''b'");
});

test("refuses a template the image platform lacks capabilities for", async () => {
  const platform = BuildImage.Platform({
    capabilities: [],
    build: () => Effect.die(new Error("the backend ran")),
  });

  const built = Template.make("alpine:latest", Instruction.copy(["./a"], "/a", { chmod: "0755" }));

  const encoded = Schema.encodeSync(Template.Template)(built);
  const decoded = Schema.decodeSync(Template.Template)(encoded);

  expect(Template.toContainerfile(decoded)).toBe(Template.toContainerfile(built));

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

test("builds a template the image platform is capable of", async () => {
  const platform = BuildImage.Platform({
    capabilities: ["copy.chmod"],
    build: (template) => Effect.succeed(Snapshot.make(`${template.image}:v1`)),
  });

  const template = Template.make(
    "alpine:latest",
    Instruction.copy(["./a"], "/a", { chmod: "0755" }),
  );

  const snapshot = await Effect.runPromise(
    BuildImage.BuildImage(BuildImage.DefaultRole, "copy.chmod").pipe(
      Effect.flatMap((image) => image.build(template)),
      Effect.provide(BuildImage.layer(platform)),
    ),
  );

  expect(snapshot).toBe("alpine:latest:v1");
});
