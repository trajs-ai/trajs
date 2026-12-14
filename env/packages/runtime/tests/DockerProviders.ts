import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NodeServices } from "@effect/platform-node";
import { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { BuildError, Builder, Template } from "@trajs/env-build";
import { RpcFileHandleEnv, RpcFileSystemEnv, RpcProcessEnv } from "@trajs/env-rpc";
import { Context, Effect, Formatter, Layer, Predicate } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

import * as Runtime from "#/Runtime.ts";
import { InstanceError, StartError } from "#/RuntimeError.ts";

import { docker } from "./Docker.ts";

// The port the agent listens on inside the container. A published port maps it
// to a host port the daemon picks.
const agentPort = 9200;

// The agent carries every service, so each one answers on its own path of that
// one port.
const agentPaths = {
  fileHandle: "/file-handle",
  fileSystem: "/file-system",
  process: "/process",
} as const;

const agentScript = "/opt/trajs/bin.mjs";

const ok = (exit: ProcessEnv.Exit): boolean =>
  Predicate.isTagged(exit, "Exited") && Number(exit.code) === 0;

// A build without a context gets a temporary directory the builder owns.
const temporary = (prefix: string): Promise<string> => mkdtemp(join(tmpdir(), prefix));

const buildContext = (options?: Builder.BuildOptions): Effect.Effect<string> =>
  options?.context === undefined
    ? Effect.promise(() => temporary("trajs-build-"))
    : Effect.succeed(options.context);

export const DockerBuilder = Builder.make(
  (template, options) =>
    Effect.gen(function* () {
      const d = yield* docker;

      const failed = (cause: unknown) => BuildError.failed(Formatter.format(cause));

      const run = (args: ReadonlyArray<string>) => d.run(args).pipe(Effect.mapError(failed));

      const context = yield* buildContext(options);

      const containerfile = join(context, "Containerfile");

      yield* Effect.promise(() =>
        writeFile(containerfile, Template.toContainerfile(template), "utf8"),
      );

      const reference = `trajs-env:${randomUUID().replaceAll("-", "").slice(0, 12)}`;

      const built = yield* run(["build", "--tag", reference, "--file", containerfile, context]);

      if (!ok(built.exit)) {
        return yield* BuildError.failed(`${built.stdout}\n${built.stderr}`.trim());
      }

      const inspected = yield* run(["image", "inspect", "--format", "{{.Id}}", reference]);

      if (!ok(inspected.exit)) {
        return yield* BuildError.failed(inspected.stderr.trim());
      }

      return { reference, digest: inspected.stdout.trim() };
    }).pipe(Effect.provide(NodeServices.layer)),
  {
    capabilities: [
      "copy.chmod",
      "copy.chown",
      "copy.link",
      "env.persist",
      "run.mount.cache",
      "run.mount.tmpfs",
      "run.network.host",
      "run.network.none",
    ],
  },
);

// A published port accepts a connection before the agent inside the container
// listens, so readiness is the WebSocket handshake itself.
const opened = (url: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = new WebSocket(url);

    socket.addEventListener("open", () => {
      socket.close();
      resolve(true);
    });
    socket.addEventListener("error", () => resolve(false));
  });

const waitForAgent = (url: string): Effect.Effect<void, string> => {
  const attempt = (remaining: number): Effect.Effect<void, string> =>
    Effect.promise(() => opened(url)).pipe(
      Effect.flatMap((open) => {
        if (open) return Effect.void;

        return remaining <= 0
          ? Effect.fail(`no agent at ${url}`)
          : Effect.sleep("100 millis").pipe(Effect.andThen(attempt(remaining - 1)));
      }),
    );

  return attempt(150);
};

const socket = (url: string) =>
  Socket.layerWebSocket(url).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal));

const protocol = (url: string) =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(socket(url)),
    Layer.provide(RpcSerialization.layerSchemaBinary()),
  );

const fileSystemClient = (url: string) =>
  RpcFileSystemEnv.layer.pipe(
    Layer.provide(RpcFileSystemEnv.clientLayer.pipe(Layer.provide(protocol(url)))),
  );

const fileHandleClient = (url: string) =>
  RpcFileHandleEnv.layer.pipe(
    Layer.provide(RpcFileHandleEnv.clientLayer.pipe(Layer.provide(protocol(url)))),
  );

const processClient = (url: string) =>
  RpcProcessEnv.layer.pipe(
    Layer.provide(RpcProcessEnv.clientLayer.pipe(Layer.provide(protocol(url)))),
  );

export const DockerRuntime = Runtime.make(
  (snapshot, options) =>
    Effect.gen(function* () {
      const d = yield* docker;
      const artifact = snapshot.artifact;
      const name = `trajs-${randomUUID().replaceAll("-", "").slice(0, 12)}`;

      const failed = (cause: unknown) => StartError.failed(artifact, cause);

      const run = (args: ReadonlyArray<string>) => d.run(args).pipe(Effect.mapError(failed));

      const args = ["run", "--detach", "--name", name];

      if (options?.resources?.cpuCount !== undefined) {
        args.push("--cpus", String(options.resources.cpuCount));
      }

      if (options?.resources?.memoryMB !== undefined) {
        args.push("--memory", `${options.resources.memoryMB}m`);
      }

      for (const [key, value] of Object.entries(options?.environment ?? {})) {
        args.push("-e", `${key}=${value}`);
      }

      args.push("-p", `127.0.0.1::${agentPort}`);

      args.push(artifact.reference, ...snapshot.start.cmd);

      const started = yield* run(args);

      if (!ok(started.exit)) {
        return yield* failed(started.stderr.trim());
      }

      const container = started.stdout.trim();

      yield* Effect.addFinalizer(() => run(["rm", "--force", container]).pipe(Effect.ignore));

      // The agent serves the container's own file system, file handles and
      // processes, so the instance carries real capabilities instead of a
      // wrapper that simulates them.
      yield* run([
        "exec",
        "--detach",
        container,
        "node",
        agentScript,
        "--port",
        String(agentPort),
        "--host",
        "0.0.0.0",
      ]).pipe(
        Effect.flatMap((output) => (ok(output.exit) ? Effect.void : failed(output.stderr.trim()))),
      );

      const published = (port: number) =>
        run(["port", container, `${port}/tcp`]).pipe(
          Effect.flatMap((output) => {
            const line = output.stdout.trim().split("\n")[0] ?? "";
            const hostPort = Number(line.slice(line.lastIndexOf(":") + 1));

            return Number.isFinite(hostPort) && hostPort > 0
              ? Effect.succeed(hostPort)
              : failed(`No published port for ${port}`);
          }),
        );

      const origin = `ws://127.0.0.1:${yield* published(agentPort)}`;

      const urls = {
        fileHandle: `${origin}${agentPaths.fileHandle}`,
        fileSystem: `${origin}${agentPaths.fileSystem}`,
        process: `${origin}${agentPaths.process}`,
      };

      // The agent registers every path before it accepts connections, so one
      // handshake proves all three are ready.
      yield* waitForAgent(urls.fileSystem).pipe(Effect.mapError(failed));

      const clients = Layer.mergeAll(
        fileHandleClient(urls.fileHandle),
        fileSystemClient(urls.fileSystem),
        processClient(urls.process),
      );

      const context = yield* clients.pipe(Layer.build);

      const instanceFailed = (operation: "wait" | "stop") => (cause: unknown) =>
        new InstanceError({ id: container, operation, cause });

      return {
        id: container,
        process: Context.get(context, ProcessEnv.Process),
        fileSystem: Context.get(context, FileSystemEnv.FileSystem),
        fileHandle: Context.get(context, FileHandleEnv.FileHandle),
        // `docker wait` answers the container's exit code on stdout, and the
        // code of the CLI itself says nothing about the container.
        wait: d.run(["wait", container]).pipe(
          Effect.flatMap((output) => {
            const code = Number(output.stdout.trim());

            return Number.isFinite(code)
              ? Effect.succeed({
                  _tag: "Exited" as const,
                  code: ChildProcessSpawner.ExitCode(code),
                })
              : Effect.fail(`docker wait answered '${output.stdout.trim()}'`);
          }),
          Effect.mapError(instanceFailed("wait")),
        ),
        stop: run(["rm", "--force", container]).pipe(
          Effect.asVoid,
          Effect.mapError(instanceFailed("stop")),
        ),
      };
    }).pipe(Effect.provide(NodeServices.layer)),
  {
    capabilities: ["environment", "resources.cpuCount", "resources.memoryMB", "start.ready"],
  },
);
