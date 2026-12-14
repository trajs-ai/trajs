import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ProcessEnv } from "@trajs/env";
import { Snapshot, Template } from "@trajs/env-build";
import { Effect, Option, Predicate, Stream } from "effect";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";

import { dockerCli } from "./Docker.ts";
import { DockerBuilder, DockerRuntime } from "./DockerProviders.ts";

const minutes = (count: number) => count * 60_000;

// The image carries the agent as one file, so the service entry is bundled here
// rather than in the container.
const prepareContext = async (): Promise<string> => {
  const context = await mkdtemp(join(tmpdir(), "trajs-docker-"));

  await mkdir(join(context, "app"), { recursive: true });

  await build({
    entryPoints: [fileURLToPath(import.meta.resolve("@trajs/env-rpcd/bin"))],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: join(context, "agent/bin.mjs"),
    banner: {
      js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
    },
    logLevel: "warning",
  });

  // A workload that lives long enough for the agent to observe it, and reports
  // an exit code of its own.
  await writeFile(
    join(context, "app/main.mjs"),
    [
      'import { writeFileSync } from "node:fs";',
      'setTimeout(() => writeFileSync("/app/ready", "ready"), 1200);',
      'console.log("workload started");',
      "setTimeout(() => process.exit(7), 4000);",
      "",
    ].join("\n"),
    "utf8",
  );

  await writeFile(
    join(context, "app/ready.mjs"),
    [
      'import { existsSync } from "node:fs";',
      'process.exit(existsSync("/app/ready") ? 0 : 1);',
      "",
    ].join("\n"),
    "utf8",
  );

  return context;
};

const template = () =>
  Template.fromImage("node:22-alpine").pipe(
    Template.copy(["./agent/bin.mjs"], "/opt/trajs/bin.mjs"),
    Template.copy(["./app"], "/app"),
    Template.workdir("/app"),
    Template.start(["node", "/app/main.mjs"], {
      ready: { cmd: ["node", "/app/ready.mjs"] },
    }),
  );

const hasDocker = (): boolean => {
  try {
    dockerCli("version", "--format", "{{.Server.Version}}");

    return true;
  } catch {
    return false;
  }
};

const codeOf = (exit: ProcessEnv.Exit): number | undefined =>
  Predicate.isTagged(exit, "Exited") ? Number(exit.code) : undefined;

describe.skipIf(!hasDocker())("a docker host", () => {
  let context: string;
  let built: Snapshot;

  beforeAll(async () => {
    context = await prepareContext();
    built = await Effect.runPromise(DockerBuilder.build(template(), { context }));
  }, minutes(5));

  afterAll(async () => {
    if (built !== undefined) dockerCli("rmi", "--force", built.artifact.reference);

    await rm(context, { recursive: true, force: true });
  });

  test("the build answers a reference, a digest and the start command", () => {
    expect(built.artifact.reference.length).toBeGreaterThan(0);
    expect(built.artifact.digest.startsWith("sha256:")).toBe(true);
    expect(built.start.cmd.join(" ")).toBe("node /app/main.mjs");
    expect(built.start.ready?.cmd.join(" ")).toBe("node /app/ready.mjs");
  });

  test(
    "an instance answers for the container's own process, files and handles",
    async () => {
      const observed = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const instance = yield* DockerRuntime.start(built, {
              environment: { FOO: "bar" },
              resources: { cpuCount: 1, memoryMB: 512 },
            });

            const ran = yield* ProcessEnv.run({
              program: "sh",
              args: ["-c", "echo out; echo err >&2; echo $FOO; pwd"],
            }).pipe(Effect.provideService(ProcessEnv.Process, instance.process));

            const stat = yield* instance.fileSystem.stat("/app/ready");

            const read = yield* instance.fileSystem
              .read("/app/ready")
              .pipe(Stream.decodeText(), Stream.mkString);

            yield* instance.fileSystem.write("/app/written.txt", new TextEncoder().encode("hello"));

            const written = yield* instance.fileSystem
              .read("/app/written.txt")
              .pipe(Stream.decodeText(), Stream.mkString);

            const entries = yield* instance.fileSystem.readDirectory("/app");

            const outside = yield* Effect.sync(() =>
              dockerCli("exec", instance.id, "cat", "/app/written.txt"),
            );

            yield* instance.fileSystem.write("/app/handle.txt", new TextEncoder().encode("abcdef"));

            const handled = yield* Effect.scoped(
              Effect.gen(function* () {
                const file = yield* instance.fileHandle.open("/app/handle.txt", {
                  access: "readWrite",
                });

                yield* file.write(new TextEncoder().encode("abcdef"));
                yield* file.seek(2, "start");
                yield* file.write(new TextEncoder().encode("XY"));
                yield* file.seek(0, "start");

                return yield* file.read(6);
              }),
            );

            const stats = yield* Effect.forEach(Array.from({ length: 20 }), () =>
              instance.fileSystem.stat("/app/ready"),
            );

            const first = yield* instance.wait;
            const second = yield* instance.wait;

            return {
              id: instance.id,
              ran,
              stat,
              read,
              written,
              entries,
              outside,
              handled,
              stats,
              first,
              second,
            };
          }),
        ),
      );

      expect(observed.id.length).toBeGreaterThan(0);

      const stdout = new TextDecoder().decode(observed.ran.stdout);

      expect(stdout).toContain("out");
      expect(stdout).toContain("bar");
      expect(stdout).toContain("/app");
      expect(new TextDecoder().decode(observed.ran.stderr)).toContain("err");
      expect(codeOf(observed.ran.exit)).toBe(0);

      expect(observed.stat.type).toBe("file");
      expect(observed.read).toBe("ready");
      expect(observed.written).toBe("hello");
      expect(observed.outside.trim()).toBe("hello");
      expect(observed.entries.some((entry) => entry.name === "written.txt")).toBe(true);

      expect(
        Option.isSome(observed.handled) && new TextDecoder().decode(observed.handled.value),
      ).toBe("abXYef");

      expect(observed.stats).toHaveLength(20);

      expect(codeOf(observed.first)).toBe(7);
      expect(observed.second).toEqual(observed.first);

      // The scope that started the instance closed above, so its container is
      // gone.
      expect(
        dockerCli("ps", "--all", "--filter", "name=trajs-", "--format", "{{.Names}}").trim(),
      ).toBe("");
    },
    minutes(2),
  );

  test(
    "a workload that exits at once is reported as a provider failure",
    async () => {
      const doomed = Snapshot.make({
        artifact: built.artifact,
        start: { cmd: ["sh", "-c", "exit 3"], ready: { cmd: ["true"] } },
      });

      const failure = await Effect.runPromise(
        Effect.flip(Effect.scoped(DockerRuntime.start(doomed))),
      );

      expect(failure.reason._tag).toBe("StartFailed");
      expect(Predicate.isTagged(failure.reason, "StartExited")).toBe(false);
    },
    minutes(2),
  );
});
