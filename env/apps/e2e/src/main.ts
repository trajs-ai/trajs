import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { TerminalEnv } from "@trajs/env";
import { Snapshot, Template } from "@trajs/env-build";
import { Runtime } from "@trajs/env-runtime";
import { Bytes, Effect, Layer, Option, Predicate, Stream } from "effect";

import { DockerBuilder, DockerRuntime } from "#/Providers.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const context = join(tmpdir(), "trajs-e2e-context");

const failures: Array<string> = [];

const check = (name: string, passed: boolean, detail = ""): void => {
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}${detail === "" ? "" : `  (${detail})`}`);

  if (!passed) {
    failures.push(name);
  }
};

const measure = (label: string, milliseconds: number): void => {
  console.log(`MEASURE  ${label}: ${milliseconds}ms`);
};

const docker = (...args: ReadonlyArray<string>): string =>
  execFileSync("docker", [...args], { encoding: "utf8" });

const bundleAgent = (): string => {
  const pnpm = join(root, "node_modules/.pnpm");
  const directory = readdirSync(pnpm).find((name) => name.startsWith("esbuild@"));

  if (directory === undefined) {
    throw new Error("esbuild is not installed");
  }

  const esbuild = join(pnpm, directory, "node_modules/esbuild/bin/esbuild");
  const outfile = join(context, "agent/bin.mjs");

  mkdirSync(dirname(outfile), { recursive: true });

  execFileSync(
    esbuild,
    [
      join(root, "env/apps/rpc-cli/src/bin.ts"),
      "--bundle",
      "--platform=node",
      "--format=esm",
      "--target=node22",
      `--outfile=${outfile}`,
      "--banner:js=import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
      "--log-level=warning",
    ],
    { stdio: "inherit" },
  );

  return outfile;
};

const prepareContext = (): void => {
  rmSync(context, { recursive: true, force: true });
  mkdirSync(join(context, "app"), { recursive: true });

  bundleAgent();

  writeFileSync(
    join(context, "app/main.mjs"),
    [
      'import { writeFileSync } from "node:fs";',
      'setTimeout(() => writeFileSync("/app/ready", "ready"), 1200);',
      'console.log("workload started");',
      "setTimeout(() => process.exit(7), 4000);",
      "",
    ].join("\n"),
  );

  writeFileSync(
    join(context, "app/ready.mjs"),
    [
      'import { existsSync } from "node:fs";',
      'process.exit(existsSync("/app/ready") ? 0 : 1);',
      "",
    ].join("\n"),
  );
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

const program = Effect.gen(function* () {
  const runtime = yield* Runtime.Runtime;

  const built = yield* DockerBuilder.build(template(), { context });

  check(
    "build produces a reference",
    built.artifact.reference.length > 0,
    built.artifact.reference,
  );
  check(
    "build produces a digest",
    built.artifact.digest.startsWith("sha256:"),
    built.artifact.digest.slice(0, 19),
  );
  check("snapshot keeps the start command", built.start.cmd.join(" ") === "node /app/main.mjs");
  check("snapshot keeps readiness", built.start.ready?.cmd.join(" ") === "node /app/ready.mjs");

  yield* Effect.scoped(
    Effect.gen(function* () {
      const readyStarted = Date.now();

      const instance = yield* runtime.start(built, {
        environment: { FOO: "bar" },
        resources: { cpuCount: 1, memoryMB: 512 },
      });

      measure("start incl. readiness probe", Date.now() - readyStarted);

      check("instance has an id", instance.id.length > 0, instance.id.slice(0, 12));

      const ran = yield* TerminalEnv.run({
        program: "sh",
        args: ["-c", "echo out; echo err >&2; echo $FOO; pwd"],
      }).pipe(Effect.provideService(TerminalEnv.Terminal, instance.terminal));

      const stdout = new TextDecoder().decode(ran.stdout);
      check("terminal runs inside the container", stdout.includes("out"), JSON.stringify(stdout));
      check("terminal carries the start environment", stdout.includes("bar"));
      check("terminal keeps the image workdir", stdout.includes("/app"));
      check("terminal keeps stderr apart", new TextDecoder().decode(ran.stderr).includes("err"));
      check(
        "terminal reports the exit",
        Predicate.isTagged(ran.exit, "Exited") && Number(ran.exit.code) === 0,
      );

      const stat = yield* instance.fileSystem.stat("/app/ready");
      check("file system sees the workload's file", stat.type === "file", `size=${stat.size}`);

      const read = yield* instance.fileSystem
        .read("/app/ready")
        .pipe(Stream.runCollect, Effect.map(Bytes.concat));

      check("file system reads the container's bytes", new TextDecoder().decode(read) === "ready");

      yield* instance.fileSystem.write("/app/written.txt", new TextEncoder().encode("hello"));

      const written = yield* instance.fileSystem
        .read("/app/written.txt")
        .pipe(Stream.runCollect, Effect.map(Bytes.concat));

      check("file system writes into the container", new TextDecoder().decode(written) === "hello");
      check(
        "the written file exists in the container",
        docker("exec", instance.id, "cat", "/app/written.txt").trim() === "hello",
      );

      const entries = yield* instance.fileSystem.readDirectory("/app");
      check(
        "file system lists the container's directory",
        entries.some((entry) => entry.name === "written.txt"),
        entries.map((entry) => entry.name).join(","),
      );

      yield* instance.fileSystem.write("/app/handle.txt", new TextEncoder().encode("abcdef"));

      const writable = yield* Effect.scoped(
        Effect.gen(function* () {
          const file = yield* instance.fileHandle.open("/app/handle.txt", { access: "readWrite" });
          yield* file.write(new TextEncoder().encode("abcdef"));
          yield* file.seek(2, "start");
          yield* file.write(new TextEncoder().encode("XY"));
          yield* file.seek(0, "start");
          const bytes = yield* file.read(6);

          return bytes;
        }),
      );

      check(
        "file handle seeks and writes in place",
        Option.isSome(writable) && new TextDecoder().decode(writable.value) === "abXYef",
        Option.isSome(writable) ? new TextDecoder().decode(writable.value) : "none",
      );

      const latencyStarted = Date.now();
      yield* Effect.forEach(Array.from({ length: 20 }), () =>
        instance.fileSystem.stat("/app/ready"),
      );
      measure("20 × fileSystem.stat over RPC", Date.now() - latencyStarted);

      const first = yield* instance.wait;
      const second = yield* instance.wait;
      check(
        "wait reports the workload's exit code",
        Predicate.isTagged(first, "Exited") && Number(first.code) === 7,
        JSON.stringify(first),
      );
      check("wait is observed once", JSON.stringify(first) === JSON.stringify(second));
    }),
  );

  const remaining = docker("ps", "--all", "--filter", "name=trajs-", "--format", "{{.Names}}");
  check("scope close removes the container", remaining.trim() === "", remaining.trim());

  return built.artifact.reference;
});

const exitsBeforeReady = Effect.gen(function* () {
  const runtime = yield* Runtime.Runtime;

  const built = yield* DockerBuilder.build(template(), { context });

  const doomed = Snapshot.make({
    artifact: built.artifact,
    start: { cmd: ["sh", "-c", "exit 3"], ready: { cmd: ["true"] } },
  });

  const failure = yield* Effect.scoped(runtime.start(doomed)).pipe(Effect.flip);

  // The provider has to start its agent before it can observe the workload, and
  // a workload that exits at once stops the container before that happens. The
  // failure is therefore the provider's, and not the workload's own exit.
  check(
    "a workload that exits at once is reported as a provider failure",
    Predicate.isTagged(failure.reason, "StartFailed"),
    failure.reason._tag,
  );
  check(
    "the workload's own exit code is not reported",
    !Predicate.isTagged(failure.reason, "StartExited"),
    failure.reason._tag,
  );

  return built.artifact.reference;
});

const main = Effect.gen(function* () {
  prepareContext();

  const reference = yield* program;
  const doomedReference = yield* exitsBeforeReady;

  docker("rmi", "--force", reference);
  docker("rmi", "--force", doomedReference);
}).pipe(
  Effect.provide(Layer.mergeAll(NodeServices.layer, Layer.succeed(Runtime.Runtime, DockerRuntime))),
);

await Effect.runPromise(main).catch((cause: unknown) => {
  console.dir(cause, { depth: 10 });

  if (cause instanceof Error) {
    console.log("MESSAGE", cause.message);
  }

  failures.push("the run raised");
});

console.log(failures.length === 0 ? "\nALL PASSED" : `\nFAILED: ${failures.join("; ")}`);

process.exit(failures.length === 0 ? 0 : 1);
