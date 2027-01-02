import { spawn } from "node:child_process";
import { once } from "node:events";
import { devNull } from "node:os";
import { createInterface } from "node:readline";

import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

export const cwd = new URL("../../../../apps/red/", import.meta.url);

export const daemon = Effect.acquireRelease(
  Effect.sync(() => {
    const child = spawn("vpx", ["./src/bin.ts", "--config", devNull, "--port", "0"], {
      cwd,
      detached: true,
      env: { ...process.env, TRAJS_ORIGIN: "daemon", TRAJS_OVERRIDE: "initial" },
      stdio: ["ignore", "pipe", "inherit"],
    });

    return { child, exited: once(child, "exit") };
  }),
  ({ child, exited }) =>
    Effect.promise(async () => {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        process.kill(-child.pid, "SIGTERM");
      }

      await exited;
    }),
).pipe(
  Effect.flatMap(({ child }) =>
    Effect.promise(async () => {
      const lines = createInterface({ input: child.stdout });

      let failure: string | undefined;

      for await (const line of lines) {
        if (line.includes("ERROR")) failure = line;

        const match = /Listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(line);

        if (match) {
          child.stdout.resume();

          return match[1];
        }
      }

      throw new Error(failure ?? "red exited before announcing its loopback address");
    }),
  ),
);

export const http = (url: string) =>
  RpcClient.layerProtocolHttp({ url }).pipe(
    Layer.provide([FetchHttpClient.layer, RpcSerialization.layerSchemaBinary()]),
  );

const sockets = (origin: string) =>
  RemoteSocket.clientLayer(origin).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal));

export const processes = (origin: string) =>
  Remote.layer.pipe(
    Layer.provide([
      Remote.clientLayer.pipe(Layer.provide(http(origin + "/process"))),
      sockets(origin),
    ]),
  );

export const terminals = (origin: string) =>
  RemotePty.layer.pipe(
    Layer.provide([
      RemotePty.clientLayer.pipe(Layer.provide(http(origin + "/pty"))),
      sockets(origin),
    ]),
  );
