import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NodeServices } from "@effect/platform-node";
import { FileHandleEnv, FileSystemEnv, TerminalEnv } from "@trajs/env";
import { BuildError, Builder, Template } from "@trajs/env-build";
import { RpcFileHandleEnv, RpcFileSystemEnv, RpcTerminalEnv } from "@trajs/env-rpc";
import { InstanceError, Runtime, StartError } from "@trajs/env-runtime";
import { Context, Effect, Formatter, Layer, Predicate } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

import { docker, text } from "#/Docker.ts";

// The ports the agent listens on inside the container. A published port maps
// each one to a host port the daemon picks.
const agentPorts = { fileHandle: 9200, fileSystem: 9201, terminal: 9202 } as const;

const agentPath = "/opt/trajs/bin.mjs";

const ok = (exit: TerminalEnv.Exit): boolean =>
  Predicate.isTagged(exit, "Exited") && Number(exit.code) === 0;

export const DockerBuilder = Builder.make(
  (template, options) =>
    Effect.gen(function* () {
      const d = yield* docker;

      const failed = (cause: unknown) => BuildError.failed(Formatter.format(cause));

      const run = (args: ReadonlyArray<string>) => d.run(args).pipe(Effect.mapError(failed));

      const context =
        options?.context ?? (yield* Effect.promise(() => mkdtemp(join(tmpdir(), "trajs-build-"))));

      const containerfile = join(context, "Containerfile");

      yield* Effect.promise(() =>
        writeFile(containerfile, Template.toContainerfile(template), "utf8"),
      );

      const reference = `trajs-env:${randomUUID().replaceAll("-", "").slice(0, 12)}`;

      const built = yield* run(["build", "--tag", reference, "--file", containerfile, context]);

      if (!ok(built.exit)) {
        return yield* BuildError.failed(`${text(built.stdout)}\n${text(built.stderr)}`.trim());
      }

      const inspected = yield* run(["image", "inspect", "--format", "{{.Id}}", reference]);

      if (!ok(inspected.exit)) {
        return yield* BuildError.failed(text(inspected.stderr).trim());
      }

      return { reference, digest: text(inspected.stdout).trim() };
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
const waitForAgent = (url: string): Effect.Effect<void, Error> => {
  const attempt = (remaining: number): Effect.Effect<void, Error> =>
    Effect.tryPromise({
      try: () =>
        new Promise<void>((resolve, reject) => {
          const socket = new WebSocket(url);

          socket.addEventListener("open", () => {
            socket.close();
            resolve();
          });
          socket.addEventListener("error", () => reject(new Error(`no agent at ${url}`)));
        }),
      catch: (cause) => new Error(String(cause)),
    }).pipe(
      Effect.catch(() =>
        remaining <= 0
          ? Effect.fail(new Error(`no agent at ${url}`))
          : Effect.sleep("100 millis").pipe(Effect.andThen(attempt(remaining - 1))),
      ),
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

const terminalClient = (url: string) =>
  RpcTerminalEnv.layer.pipe(
    Layer.provide(RpcTerminalEnv.clientLayer.pipe(Layer.provide(protocol(url)))),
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

      for (const port of Object.values(agentPorts)) {
        args.push("-p", `127.0.0.1::${port}`);
      }

      args.push(artifact.reference, ...snapshot.start.cmd);

      const started = yield* run(args);

      if (!ok(started.exit)) {
        return yield* failed(text(started.stderr).trim());
      }

      const container = text(started.stdout).trim();

      yield* Effect.addFinalizer(() => run(["rm", "--force", container]).pipe(Effect.ignore));

      // The agent serves the container's own file system, file handles and
      // terminal, so the instance carries real capabilities instead of a
      // wrapper that simulates them.
      const serve = (service: string, port: number) =>
        run([
          "exec",
          "--detach",
          container,
          "node",
          agentPath,
          service,
          "--port",
          String(port),
          "--host",
          "0.0.0.0",
        ]).pipe(
          Effect.flatMap((output) =>
            ok(output.exit) ? Effect.void : failed(text(output.stderr).trim()),
          ),
        );

      yield* serve("file-handle", agentPorts.fileHandle);
      yield* serve("file-system", agentPorts.fileSystem);
      yield* serve("terminal", agentPorts.terminal);

      const published = (port: number) =>
        run(["port", container, `${port}/tcp`]).pipe(
          Effect.flatMap((output) => {
            const line = text(output.stdout).trim().split("\n")[0] ?? "";
            const hostPort = Number(line.slice(line.lastIndexOf(":") + 1));

            return Number.isFinite(hostPort) && hostPort > 0
              ? Effect.succeed(hostPort)
              : failed(`No published port for ${port}`);
          }),
        );

      const ports = {
        fileHandle: yield* published(agentPorts.fileHandle),
        fileSystem: yield* published(agentPorts.fileSystem),
        terminal: yield* published(agentPorts.terminal),
      };

      const urls = {
        fileHandle: `ws://127.0.0.1:${ports.fileHandle}/rpc`,
        fileSystem: `ws://127.0.0.1:${ports.fileSystem}/rpc`,
        terminal: `ws://127.0.0.1:${ports.terminal}/rpc`,
      };

      yield* Effect.forEach(
        Object.values(urls),
        (url) => waitForAgent(url).pipe(Effect.mapError(failed)),
        { concurrency: "unbounded", discard: true },
      );

      const context = yield* Layer.build(
        Layer.mergeAll(
          fileHandleClient(urls.fileHandle),
          fileSystemClient(urls.fileSystem),
          terminalClient(urls.terminal),
        ),
      );

      const instanceFailed = (operation: "wait" | "stop") => (cause: unknown) =>
        new InstanceError({ id: container, operation, cause });

      return {
        id: container,
        terminal: Context.get(context, TerminalEnv.Terminal),
        fileSystem: Context.get(context, FileSystemEnv.FileSystem),
        fileHandle: Context.get(context, FileHandleEnv.FileHandle),
        // `docker wait` answers the container's exit code on stdout, and the
        // code of the CLI itself says nothing about the container.
        wait: d.run(["wait", container]).pipe(
          Effect.flatMap((output) => {
            const code = Number(text(output.stdout).trim());

            return Number.isFinite(code)
              ? Effect.succeed({
                  _tag: "Exited" as const,
                  code: ChildProcessSpawner.ExitCode(code),
                })
              : Effect.fail(new Error(`docker wait answered '${text(output.stdout).trim()}'`));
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
