import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { NodePtyEnv } from "@trajs/env-platform-node";
import * as RemoteChildProcessSpawner from "@trajs/env/remote/RemoteChildProcessSpawner";
import * as RemoteFileSystem from "@trajs/env/remote/RemoteFileSystem";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import * as HttpRouter from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RedConfig from "#/RedConfig.ts";

const fileSystem = RemoteFileSystem.serverLayer.pipe(
  Layer.provide(RpcServer.layerProtocolHttp({ path: "/fs" })),
);

const socket = <R>(
  path: HttpRouter.PathInput,
  service: Effect.Effect<RemoteSocket.Server, never, R>,
) =>
  service.pipe(
    Effect.map(({ accept }) =>
      HttpRouter.add("GET", path, (request) =>
        request.upgrade.pipe(
          Effect.flatMap(accept),
          Effect.as(HttpServerResponse.empty()),
          Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 400 })),
        ),
      ),
    ),
    Layer.unwrap,
  );

const stdio = socket("/stdio", RemoteSocket.Stdio).pipe(
  Layer.provide(RemoteChildProcessSpawner.serverLayer),
  Layer.provide(RpcServer.layerProtocolHttp({ path: "/process" })),
);

const pty = socket("/pty", RemoteSocket.Pty).pipe(
  Layer.provide(RemotePty.serverLayer),
  Layer.provide(RpcServer.layerProtocolHttp({ path: "/pty" })),
  Layer.provide(NodePtyEnv.layer),
);

const app = HttpRouter.serve(Layer.mergeAll(fileSystem, stdio, pty)).pipe(
  Layer.provide(RpcSerialization.layerSchemaBinary()),
);

interface Flags {
  readonly config: string;
  readonly port: Option.Option<number>;
  readonly host: Option.Option<string>;
}

export const command: Command.Command<"red", Flags, {}, ServeError | RedConfig.RedConfigError> =
  Command.make(
    "red",
    {
      config: Flag.String("config").pipe(Flag.withDefault(RedConfig.defaultPath)),
      port: Flag.Int("port").pipe(Flag.optional),
      host: Flag.String("host").pipe(Flag.optional),
    },
    ({ config, port, host }) =>
      Effect.gen(function* () {
        const settings = yield* RedConfig.read(config);

        const server = NodeHttpServer.layer(() => createServer(), {
          port: Option.getOrElse(port, () => settings.port),
          host: Option.getOrElse(host, () => settings.host),
        });

        return yield* app.pipe(
          Layer.provide(
            Layer.succeed(RemoteChildProcessSpawner.forceKillAfter, settings.forceKillAfter),
          ),
          Layer.provide(server),
          Layer.launch,
        );
      }),
  );
