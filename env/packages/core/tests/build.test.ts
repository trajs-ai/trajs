import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import * as Mount from "#/build/Mount.ts";
import { Snapshot } from "#/build/Snapshot.ts";
import * as Template from "#/build/Template.ts";
import * as ImagePlatform from "#/platform/ImagePlatform.ts";

test("renders every instruction in order, then the start command", () => {
  const containerfile = Template.make("ubuntu:24.04").pipe(
    Template.run("echo hello"),
    Template.env({ B: "2", A: "1" }),
    Template.copy(["./src"], "/app"),
    Template.workdir("/app"),
    Template.user("nobody"),
    Template.start(["node", "app.js"]),
  );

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
  expect(Template.toContainerfile(Template.make("alpine:latest"))).toBe(
    'FROM alpine:latest\nCMD ["sleep","infinity"]\n',
  );
});

test("copies several sources to one destination", () => {
  const containerfile = Template.make("alpine:latest").pipe(Template.copy(["./a", "./b"], "/app"));

  expect(Template.toContainerfile(containerfile)).toContain('COPY ["./a","./b","/app"]');
});

test("renders the parameters a backend has to be capable of", () => {
  const containerfile = Template.make("ubuntu:24.04").pipe(
    Template.run("npm ci", {
      mounts: [
        Mount.cache("/root/.npm", { id: "npm", sharing: "locked" }),
        Mount.tmpfs("/tmp", { size: "1g" }),
      ],
      network: "none",
    }),
    Template.copy(["./src"], "/app", { chown: "1000:1000", chmod: "0755", link: true }),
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
  const template = Template.make("ubuntu:24.04").pipe(
    Template.copy(["./a"], "/a", { chmod: "0755" }),
    Template.copy(["./b"], "/b", { chmod: "0644", link: true }),
    Template.run("npm ci", {
      mounts: [Mount.cache("/root/.npm"), Mount.tmpfs("/tmp")],
      network: "host",
    }),
  );

  expect(Template.requirements(template)).toEqual([
    "copy.chmod",
    "copy.link",
    "run.mount.cache",
    "run.mount.tmpfs",
    "run.network.host",
  ]);
});

test("requires nothing for a statement without parameters", () => {
  const template = Template.make("alpine:latest").pipe(
    Template.run("echo hello"),
    Template.copy(["./a"], "/a", { link: false }),
    Template.workdir("/a"),
    Template.user("nobody"),
  );

  expect(Template.requirements(template)).toEqual([]);
});

test("requires persistence for a variable of the image", () => {
  const template = Template.make("alpine:latest").pipe(Template.env({ A: "1" }));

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

  const platform = ImagePlatform.Platform({
    capabilities: [],
    build: (template) => {
      start = template.start;

      return Effect.succeed(Snapshot.make("example:v1"));
    },
  });

  const snapshot = await Effect.runPromise(
    ImagePlatform.Service().pipe(
      Effect.flatMap((image) => image.build(ready)),
      Effect.provide(ImagePlatform.layer(platform)),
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

  const platform = ImagePlatform.Platform({
    capabilities: [],
    build: () => Effect.succeed(Snapshot.make("example:v1")),
  });

  const snapshot = await Effect.runPromise(
    ImagePlatform.Service().pipe(
      Effect.flatMap((image) =>
        image.build(
          Template.make("alpine:latest").pipe(
            Template.start(["nginx"], { ready: Template.waitForPort(80) }),
          ),
        ),
      ),
      Effect.provide(ImagePlatform.layer(platform)),
    ),
  );

  expect(snapshot).toBe("example:v1");
});

test("lowers recipes to base instructions", () => {
  const containerfile = Template.make("ubuntu:24.04").pipe(
    Template.aptInstall("git", "ripgrep"),
    Template.gitClone("https://example.com/repo.git", { branch: "main", dest: "/src" }),
    Template.available("git", "rg"),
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
  const containerfile = Template.make("alpine:latest").pipe(Template.available("a'b"));

  expect(Template.toContainerfile(containerfile)).toContain("RUN command -v 'a'\\''b'");
});

test("refuses a template the image platform lacks capabilities for", async () => {
  const platform = ImagePlatform.Platform({
    capabilities: [],
    build: () => Effect.die(new Error("the backend ran")),
  });

  const built = Template.make("alpine:latest").pipe(
    Template.copy(["./a"], "/a", { chmod: "0755" }),
  );

  // SAFETY: Runtime capability validation is under test using a template erased to no requirements.
  const decoded = built as Template.Template;

  const error = await Effect.runPromise(
    Effect.flip(
      ImagePlatform.Service().pipe(
        Effect.flatMap((image) => image.build(decoded)),
        Effect.provide(ImagePlatform.layer(platform)),
      ),
    ),
  );

  expect(error.reason._tag).toBe("BuildUnsupported");
  expect(error.reason).toMatchObject({ missing: ["copy.chmod"] });
});

test("builds a template the image platform is capable of", async () => {
  const platform = ImagePlatform.Platform({
    capabilities: ["copy.chmod"],
    build: (template) => Effect.succeed(Snapshot.make(`${template.image}:v1`)),
  });

  const template = Template.make("alpine:latest").pipe(
    Template.copy(["./a"], "/a", { chmod: "0755" }),
  );

  const snapshot = await Effect.runPromise(
    ImagePlatform.Service(ImagePlatform.DefaultRole, "copy.chmod").pipe(
      Effect.flatMap((image) => image.build(template)),
      Effect.provide(ImagePlatform.layer(platform)),
    ),
  );

  expect(snapshot).toBe("alpine:latest:v1");
});
