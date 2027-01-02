import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NodeHttpServer } from "@effect/platform-node";
import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteFileSystem from "@trajs/env/remote/RemoteFileSystem";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { NetAddress } from "effect/net";
import { ChildProcess } from "effect/process";
import { RpcSerialization, RpcServer } from "effect/rpc";
import { expect, test } from "vite-plus/test";

import { text } from "./fixtures.ts";
import { cwd, daemon, http, processes, terminals } from "./red.ts";

const clients = (origin: string) =>
  Layer.mergeAll(
    processes(origin),
    terminals(origin),
    RemoteFileSystem.layer.pipe(
      Layer.provide(RemoteFileSystem.clientLayer.pipe(Layer.provide(http(origin + "/fs")))),
    ),
  );

test("HTTP process control and WebSocket IO share a prefixed endpoint independently of fs and PTY", () => {
  const routes = RemoteSocket.Stdio.pipe(
    Effect.map(({ accept }) =>
      HttpRouter.add("GET", "/env/stdio", (request) =>
        request.upgrade.pipe(Effect.flatMap(accept), Effect.as(HttpServerResponse.empty())),
      ),
    ),
    Layer.unwrap,
    Layer.provide(Remote.serverLayer),
    Layer.provide(RpcServer.layerProtocolHttp({ path: "/env/process" })),
  );

  const server = HttpRouter.serve(routes, { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide(RpcSerialization.layerSchemaBinary()),
    Layer.provideMerge(NodeHttpServer.layer(() => createServer(), { host: "127.0.0.1", port: 0 })),
  );

  const layer = HttpServer.HttpServer.pipe(
    Effect.map(({ address }) => processes(NetAddress.formatUrlUnsafe(address) + "/env")),
    Layer.unwrap,
    Layer.provide(server),
  );

  return Effect.gen(function* () {
    const remote = yield* Remote.RemoteChildProcessSpawner;

    for (const extendEnv of [true, false]) {
      const command = ChildProcess.make(
        process.execPath,
        ["-e", "process.stdout.write(JSON.stringify([process.env.PATH, process.env.TRAJS_TEST]))"],
        { extendEnv, env: { TRAJS_TEST: "explicit" } },
      );

      expect(yield* remote.string(command)).toBe(
        JSON.stringify([extendEnv ? process.env.PATH : undefined, "explicit"]),
      );
    }
  }).pipe(Effect.provide(layer), Effect.runPromise);
});

test("one red listener serves filesystem, process and terminal sessions in the daemon environment", () =>
  Effect.gen(function* () {
    const fs = yield* RemoteFileSystem.RemoteFileSystem;
    const remote = yield* Remote.RemoteChildProcessSpawner;
    const pty = yield* RemotePty.RemotePty;
    const directory = yield* fs.realPath("src");

    expect(directory).toBe(fileURLToPath(new URL("src", cwd)));

    for (const extendEnv of [true, false]) {
      const command = ChildProcess.make(
        "/bin/sh",
        ["-c", 'printf "%s|%s|%s" "$TRAJS_ORIGIN" "$TRAJS_OVERRIDE" "$PWD"'],
        { cwd: "src", extendEnv, env: { TRAJS_OVERRIDE: "explicit" } },
      );

      expect(yield* remote.string(command)).toBe(
        `${extendEnv ? "daemon" : ""}|explicit|${directory}`,
      );
    }

    const session = yield* pty.open({
      program: "/bin/sh",
      args: ["-c", "printf terminal; printf error >&2; exit 8"],
    });

    expect(yield* text(session.output)).toBe("terminalerror");
    expect(yield* session.exit).toEqual({ _tag: "Exited", code: 8 });
    yield* session.close;
  }).pipe(
    Effect.scoped,
    Effect.provide(daemon.pipe(Effect.map(clients), Layer.unwrap)),
    Effect.runPromise,
  ));
