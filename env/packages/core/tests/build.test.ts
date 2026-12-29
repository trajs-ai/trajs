import { Instruction, Instructions, Mount, Snapshot, Containerfile } from "@trajs/env/build";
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
  const containerfile = Containerfile.make(
    "ubuntu:24.04",
    Instruction.run("echo hello"),
    Instruction.env({ B: "2", A: "1" }),
    Instruction.copy(["./src"], "/app"),
    Instruction.workdir("/app"),
    Instruction.user("nobody"),
  ).pipe(Containerfile.start(["node", "app.js"]));

  expect(Containerfile.toContainerfile(containerfile)).toBe(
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

test("keeps a sandbox alive when the containerfile names no start command", () => {
  const containerfile = Containerfile.make("alpine:latest");

  expectTypeOf(containerfile).toEqualTypeOf<Containerfile.Containerfile<never>>();
  expect(Containerfile.toContainerfile(containerfile)).toBe(
    'FROM alpine:latest\nCMD ["sleep","infinity"]\n',
  );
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
      'CMD ["sleep","infinity"]',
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

test("keeps readiness on the containerfile without requiring it from the image platform", async () => {
  const plain = Containerfile.make("alpine:latest").pipe(Containerfile.start(["nginx"]));

  const ready = plain.pipe(
    Containerfile.start(["nginx"], { ready: { cmd: ["curl", "-sf", "http://localhost:80"] } }),
  );

  expect(Containerfile.requirements(plain)).toEqual([]);
  expect(Containerfile.requirements(ready)).toEqual([]);
  expect(Containerfile.toContainerfile(ready)).toBe(Containerfile.toContainerfile(plain));

  let start: typeof ready.start | undefined;

  const platform = BuildImage.Platform({
    capabilities: [],
    build: (containerfile) => {
      start = containerfile.start;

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
  expect(Containerfile.waitForFile("/tmp/ready")).toEqual({ cmd: ["test", "-f", "/tmp/ready"] });
  expect(Containerfile.waitForProcess("nginx")).toEqual({ cmd: ["pgrep", "nginx"] });
  expect(Containerfile.waitForPort(3000)).toEqual({
    cmd: ["sh", "-c", '[ -n "$(ss -Htuln sport = :3000)" ]'],
  });
  expect(Containerfile.waitForURL("http://localhost:3000/health")).toEqual({
    cmd: [
      "sh",
      "-c",
      'curl -s -o /dev/null -w "%{http_code}" \'http://localhost:3000/health\' | grep -q "200"',
    ],
  });
  expect(Containerfile.waitForURL("http://localhost:3000/health", 204)).toEqual({
    cmd: [
      "sh",
      "-c",
      'curl -s -o /dev/null -w "%{http_code}" \'http://localhost:3000/health\' | grep -q "204"',
    ],
  });
  expect(Containerfile.waitForTimeout(10)).toEqual({ cmd: ["sleep", "10"] });

  const platform = BuildImage.Platform({
    capabilities: [],
    build: () => Effect.succeed(Snapshot.make("example:v1")),
  });

  const snapshot = await Effect.runPromise(
    BuildImage.BuildImage().pipe(
      Effect.flatMap((image) =>
        image.build(
          Containerfile.make("alpine:latest").pipe(
            Containerfile.start(["nginx"], { ready: Containerfile.waitForPort(80) }),
          ),
        ),
      ),
      Effect.provide(BuildImage.layer(platform)),
    ),
  );

  expect(snapshot).toBe("example:v1");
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
      'CMD ["sleep","infinity"]',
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
